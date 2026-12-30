# Architecture

This document describes the internal design of the MeteoControl VCOM MCP Server. For tool arguments and limits, see [API.md](API.md).

## Module map

```text
src/
  index.ts            Process bootstrap
  config.ts           loadConfig(env) -> AppConfig
  version.ts          VERSION (single source for the server version)
  server.ts           createServer(client, logger, options)
  validation.ts       Zod schemas, range and span checks
  toolResult.ts       Output cap, JSON and resource results
  tools/
    shared.ts         ToolContext: credential check, error mapping, audit log
    systems.ts        System and virtual meter tools
    measurements.ts   Abbreviations, measurements, bulk, satellite, forecast
    devices.ts        get_devices and the three device measurement tools
    analytics.ts      Simulation, inverter PR, KPI targets, savings, yield projection
    portfolio.ts      Portfolio abbreviations and measurements
    alarms.ts         get_alarms, get_alarm
    ticketDetails.ts  get_ticket (with include parts), get_ticket_causes
    tickets.ts        get_tickets and the opt-in write tools
    utility.ts        get_current_time
    resources.ts      vcom://systems and technical-data resources
  prompts.ts          SERVER_INSTRUCTIONS and the three MCP prompts
  api/
    vcomClient.ts     Facade over the domain clients
    HttpSession.ts    Native fetch transport, OAuth, throttle, retry, cache
    rateLimit.ts      X-RateLimit-* parsing, QuotaExhaustedError
    TtlCache.ts       In-memory TTL cache with single-flight loading
    cacheTtl.ts       TTL constants
    abort.ts          Abort helpers: abortable sleep, race with a signal, abort error
    BaseClient.ts     Thin wrapper over the session
    SystemsClient.ts, MeasurementsClient.ts, DevicesClient.ts, AnalyticsClient.ts,
    PortfolioClient.ts, AlarmsClient.ts, TicketsClient.ts
    types.ts          VcomClientConfig, ApiResponse, CallOptions and response types
  utils/
    envFile.ts        Lightweight .env file loader (zero external dependencies)
    logger.ts         JSON logger on stderr, audit log, error sanitizing
    omitUndefined.ts
```

Entry and server:

- **`src/index.ts`**: Shebang (`#!/usr/bin/env node`). Loads `.env` from the current working directory first and falls back to the package root via `src/utils/envFile.ts`, calls `loadConfig(process.env)`, creates the `Logger` and the `VcomClient`, logs warnings for invalid or missing settings (without local paths), and connects the server to a `StdioServerTransport` (`@modelcontextprotocol/server/stdio`). It closes the server on `SIGINT` and `SIGTERM` and exits with code 0.
- **`src/config.ts`**: `loadConfig(env)` returns a typed `AppConfig`. It validates `LOG_LEVEL`, `ENABLE_AUDIT_LOG`, `METEOCONTROL_ENABLE_WRITE_TOOLS`, `METEOCONTROL_MIN_INTERVAL_MS` and `METEOCONTROL_CACHE`. Invalid values fall back to the default and add a warning. Missing credentials are listed in `missing`. There are no placeholder credentials.
- **`src/server.ts`**: `createServer(client, logger, options)` builds the `McpServer` with the usage instructions (`SERVER_INSTRUCTIONS`), creates the `ToolContext`, calls the `register*` functions of `src/tools/` and registers the prompts. `create_ticket` and `update_ticket` are registered only if `options.enableWriteTools` is true. The factory has no module-level state, so tests can build a server with a mock client (see `src/server.test.ts`, which uses an in-memory transport).
- **`src/validation.ts`**: Zod schemas for dates (`dateSchema`), datetimes (`datetimeSchema`, time part required), IDs, measurement abbreviations (`abbreviationSchema`, the ID rule), ticket IDs (digits only), enums and ticket fields. It also holds the enums for device types and resolutions, the span table (`MAX_SPAN`, including `minute`), the bulk and status limits (`BULK_MAX_SPAN`, `STATUS_MAX_SPAN`), and the checks `isValidRange`, `spanError`, `pairError` and `forecastWindowError`.
- **`src/prompts.ts`**: `SERVER_INSTRUCTIONS` (sent to the client at initialization) and `registerPrompts`, which registers `system_health_check`, `monthly_performance_report` and `investigate_ticket`. A prompt builds one user message from fixed text and validated arguments. It makes no API call.
- **`src/toolResult.ts`**: `jsonResult` and `resourceContent` cap output at 200,000 characters and append a truncation note.

## Tool layer

Each file in `src/tools/` exports a `register*` function that registers tools with `registerTool`, a title and MCP annotations. All handlers follow the same steps:

1. `ensureCredentials()` checks the three required environment variables.
2. Range, pair and span checks run before any API call.
3. `withAuditLog()` wraps the call and writes audit entries.
4. `handleApiError()` maps failures to safe messages.

Tool handlers pass `reqCtx.mcpReq.signal` to API client calls. GET requests pass it to `fetch`; writes use it for local waits only. See [Cancellation](#cancellation).

`handleApiError` and the resource handlers share `mapApiError`, which maps cancellations (`Request cancelled.`), `QuotaExhaustedError`, oversized responses, HTTP status codes (fixed texts per status), network errors and other errors. Raw API messages and raw request credentials are never passed on.

## Client layer

```mermaid
graph TD
    Tools[Tool handlers]
    Client[VcomClient facade]
    Systems[SystemsClient]
    Measurements[MeasurementsClient]
    Devices[DevicesClient]
    Analytics[AnalyticsClient]
    Portfolio[PortfolioClient]
    Alarms[AlarmsClient]
    Tickets[TicketsClient]
    Session[HttpSession - one instance]
    Cache[TtlCache]
    Rate[rateLimit.ts]
    API[(VCOM API v2)]

    Tools --> Client
    Client --> Systems
    Client --> Measurements
    Client --> Devices
    Client --> Analytics
    Client --> Portfolio
    Client --> Alarms
    Client --> Tickets
    Systems --> Session
    Measurements --> Session
    Devices --> Session
    Analytics --> Session
    Portfolio --> Session
    Alarms --> Session
    Tickets --> Session
    Session --> Cache
    Session --> Rate
    Session -->|login, throttle, retry| API
```

- **VcomClient**: Facade. The constructor creates one `HttpSession` and passes it to the seven domain clients.
- **Domain clients**: Build paths and query parameters and map responses. They return the response data (`response.data`), and every method takes `CallOptions` with an optional `signal`. `DevicesClient` serves all 8 device types through one path builder. `MeasurementsClient` also serves the `calculations` source. `MeasurementsClient.getMeasurements` splits the abbreviations into groups of 5 (the API limit per call), runs the calls one after another through the session and stops at the first error, and maps non-numeric values to `null`. Entries in a measurement array that are not objects (for example `null`) are skipped.
- **BaseClient**: Forwards `_get`, `_post` and `_patch` to the session and encodes path segments. The session returns an `ApiResponse` (`status` and `data` only), so the rest of the HTTP response never leaves the session.
- **`get_ticket`**: The tool handler calls `getTicket` and then one client method per requested part, one after another. A 404 on a part becomes `null`.

## HttpSession

`src/api/HttpSession.ts` owns everything that exists once per process: the native `fetch` transport, the OAuth tokens, the throttle, the retry policy and the cache. Every API and OAuth request sets `X-API-KEY`, a 30-second timeout (`AbortSignal.timeout`), a 20,000,000-byte streaming response and body cap, and `redirect: "manual"` (any 3xx response fails without following). Requests validate that paths start with `/` and not `//`. `HttpError` carries status, code and response headers only—never request headers or credentials.

### Authentication

```mermaid
sequenceDiagram
    participant R as Request
    participant S as HttpSession
    participant L as POST /login

    R->>S: request interceptor
    alt token usable
        S-->>R: add Bearer header
    else no token or expiring
        S->>S: share one acquireToken promise
        alt refresh token known
            S->>L: grant_type=refresh_token
            L-->>S: new tokens, or 400/401
        end
        opt no refresh token, or refresh rejected
            S->>L: grant_type=password
            L-->>S: tokens, or 401
        end
        S-->>R: add Bearer header
    end
```

- The client ID and secret default to the public values documented by meteocontrol (`vcom-api`). `METEOCONTROL_CLIENT_ID` and `METEOCONTROL_CLIENT_SECRET` can override them. The secret identifies the API client. It is not a user secret.
- A token is usable until 60 seconds before `expires_in` has passed. Then the session tries the refresh token first. If VCOM rejects it (400 or 401), the session discards it and logs in with the password. This also applies when a request gets a 401 and a refresh token exists: the session refreshes first and uses the password only if the refresh fails.
- Concurrent callers share one in-flight token request (single-flight), so parallel tool calls cause one login.
- An HTTP 400 or 401 on the password grant throws `Invalid MeteoControl username or password.` and starts a 60-second cooldown. During the cooldown the same error is thrown without a request, so repeated tool calls with wrong credentials do not send repeated login requests.
- On a 401 for an API request, the response interceptor first records its API quota and rate-limit headers. It then clears the token only if it is the token that request used, fetches a new one and repeats the request once.
- Login requests are not paced by the API queue. OAuth responses have separate minute and daily quota state; a reported minute reset delays the next OAuth request. The client does not impose a fixed OAuth request interval.

### Throttle

API requests use a cancellable turn queue. `throttle()` waits for its turn and sleeps until `max(now, lastRequestTime + minInterval, rateLimitedUntil)`, recording `lastRequestTime` only when a request actually dispatches. Cancelled callers leave the queue immediately without reserving ghost slots. Parallel callers get consecutive slots, so requests overlap in time but start at least `minInterval` apart. The default interval is 2000 ms and is set with `METEOCONTROL_MIN_INTERVAL_MS`. OAuth requests use separate rate-limit state and do not reserve slots in this API queue.

### Rate-limit headers

`src/api/rateLimit.ts` reads the `X-RateLimit-*` headers case-insensitively.

- After every response, `Remaining-Minute: 0` sets `rateLimitedUntil` to `Reset-Minute` (wait capped at 65 seconds). A request that is already waiting in the throttle checks this value again when its slot arrives, so queued callers wait for the reset too.
- A 429 response counts as an exhausted minute window, whatever the remaining count says. The session waits for the reset only when `Reset-Minute` is present and in the future. Otherwise the retry uses the exponential backoff.
- Clock skew: `parseRateLimit` also reads the response `Date` header. The wait is `reset - Date`, added to the local clock. Without a usable `Date` header the local clock is used. This applies to `Reset-Minute` and `Reset-Day`.
- A 429 with `Remaining-Day: 0` throws `QuotaExhaustedError`. It is not retried. The tool error contains the raw `Reset-Day` value.
- Quota state: after a 429 with `Remaining-Day: 0`, or after any response with `Remaining-Day: 0`, the session stores `quotaExhaustedUntil` (`dailyQuotaBlockedUntil` in `rateLimit.ts`). It is the `Reset-Day` time, or now plus 60 seconds if the header is missing or unreadable, and at most now plus 24 hours. A later response never shortens a running block. While `Date.now() < quotaExhaustedUntil`, `executeWithRetry` throws `QuotaExhaustedError` before the throttle and sends no request. The check runs again after the throttle wait, so queued callers stop too.

### Retry policy

`maxRetries` (3) is the total number of attempts. Every attempt passes through the throttle.

| Method | Retried on | Not retried on |
|--------|-----------|----------------|
| `GET` | Network errors (no response); status 429, 500, 502, 503, 504 | Other statuses (for example 400, 403, 404) |
| `POST`, `PATCH` | Status 429 only | Network errors, timeouts, 5xx: the server may have processed the write |

Other rules:

- The wait before a retry is `retryBaseDelay * 2^(attempt-1)` (base 1000 ms) with plus or minus 25% jitter, at most 30 seconds.
- If the failed response carried rate-limit information that delays the next request, the throttle holds the retry back and no extra backoff is added.
- A response over `maxResponseBytes` is aborted while streaming and is never retried (`HttpError` with `responseTooLarge: true`).
- A daily quota error is never retried.

### Cancellation

Each MCP tool call carries an `AbortSignal` (`reqCtx.mcpReq.signal`). `HttpSession` honors it during local waits. GET requests also pass it to `fetch`. POST and PATCH do not pass it to `fetch` after a write is sent, because the write outcome could otherwise be ambiguous.

```mermaid
sequenceDiagram
    participant C as MCP client
    participant T as Tool handler
    participant S as HttpSession
    participant A as VCOM API

    C->>T: tools/call
    T->>S: get(path, params, { signal })
    S->>S: throttle / reset wait / backoff (abortableSleep)
    S->>A: HTTP request (GET includes signal; writes do not)
    C--xT: cancel
    T-->>S: signal aborted
    S-->>T: AbortError
    T-->>C: Local error result (delivery after MCP cancellation is not guaranteed)
```

- `src/api/abort.ts` provides `createAbortError`, `isAbortError`, `throwIfAborted`, `abortableSleep` and `raceAbort`. `abortableSleep` rejects at once and clears its timer and listener.
- The retry loop checks the signal before every attempt and does not retry an abort.
- For cached calls, the shared load gets no signal, because other callers may still wait for it. `raceAbort` makes only the cancelled caller stop waiting. The load finishes and fills the cache.
- `handleApiError` maps an abort to `Error in <tool>: Request cancelled.`

### Cache

`src/api/TtlCache.ts` stores GET responses in a `Map` with an expiry time per entry. It removes expired entries when a value is stored and retains at most 500 entries and 50 MB total. When full, it evicts the oldest retained entry; single values larger than the byte budget are not stored.

- The cached value is an `ApiResponse`: the HTTP status and the response data. Headers and request metadata are not kept.

- Only calls that pass `cacheTtlMs` are cached. The key is the path plus the sorted query parameters.
- Loading is single-flight per key: parallel requests for the same key share one API call.
- Rejected loads are not stored.
- Cached values are returned as is, not copied. Callers must not change them.
- TTLs are in `src/api/cacheTtl.ts`: systems list and system details 10 minutes; technical data, device lists and KPI targets 1 hour; basics, calculation, device and portfolio abbreviations and ticket causes 24 hours. These are static metadata entries; changing measurements and statuses are not cached.
- `METEOCONTROL_CACHE=false` creates the session without a cache.

## Security and sanitization

- **Write tools are opt-in**: `create_ticket` and `update_ticket` exist only with `METEOCONTROL_ENABLE_WRITE_TOOLS=true`.
- **Validation**: Every tool argument is validated with Zod (`src/validation.ts`). IDs that become path segments accept only letters, digits, `.`, `_` and `-`. This includes device IDs and measurement abbreviations. Parameters that the VCOM API types as `datetime` need a time part. `ticketId`, `ticketIds` and `alarmId` accept digits only.
- **Untrusted text**: Alarm and ticket texts from VCOM are passed to the model unchanged. See the threat model.
- **Output cap and size limit**: Tool output is capped at 200,000 characters. API responses over 20,000,000 bytes are rejected.
- **Error sanitization**: `sanitizeErrorMessage` removes local paths and stack traces and limits length. `getSafeErrorMessage` maps HTTP statuses to fixed texts.
- **Logging**: Logs are JSON lines on stderr. Stdout carries only MCP protocol messages.
- **Audit log**: Tool and resource calls are logged (on by default, `ENABLE_AUDIT_LOG=false` turns it off). Parameters whose names contain `key` or `secret` are redacted, and strings over 100 characters are truncated.

See [SECURITY.md](../SECURITY.md) for the threat model.

## Testing

The project uses [Jest](https://jestjs.io/) with `ts-jest`.

- **Unit tests** sit next to the code (`src/**/*.test.ts`). They cover the config, `.env` loader, validation, logger, rate-limit parser, cache, session (login, refresh, throttle, retry, cancellation, cache) and domain clients. Prompts have their own tests (`src/prompts.test.ts`). Tests mock `fetch` or use local loopback HTTP servers and do not call the live API.
- **Protocol tests** (`src/server.test.ts`) connect an MCP client to the server over an in-memory transport and call the tools with a mock client.
- **Timing tests** use fake timers. They do not assert wall-clock durations.
- **Coverage**: `npm run test:ci` runs Jest with these global thresholds from `jest.config.js`: statements 85%, branches 85%, functions 90%, lines 85%. `src/index.ts` is excluded from coverage.
- **Smoke check**: `npm run smoke` runs bounded read-only checks against the live API, including discovered device, portfolio, analytics, alarm and ticket data. It prints only counts and statuses, treats 403 and 404 of optional features as "skipped" and is not part of CI. `npm run test:smoke-script` tests its ID discovery and skip helpers offline.
