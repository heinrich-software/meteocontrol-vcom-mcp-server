# Architecture Documentation

This document describes the technical design and internal workings of the MeteoControl VCOM MCP Server.

## 📦 Module Structure

The server entry point, configuration and the MCP server definition are separate modules:

- **`src/index.ts`**: The process bootstrap. Contains the shebang (`#!/usr/bin/env node`), loads a `.env` file via `dotenv`, calls `loadConfig(process.env)`, constructs the `Logger` and `VcomClient`, logs a warning if credentials are missing, calls `createServer()`, and connects the server to a `StdioServerTransport`. It closes the server on `SIGINT` and `SIGTERM` and then exits with code 0.
- **`src/config.ts`**: `loadConfig(env)` returns a typed `AppConfig`. `LOG_LEVEL` is validated (fallback: `info`). `ENABLE_AUDIT_LOG` is on unless it is `"false"`. `enableWriteTools` is true only when `METEOCONTROL_ENABLE_WRITE_TOOLS` is the literal string `"true"`. Missing credentials are listed in `missing`; there are no placeholder credentials.
- **`src/version.ts`**: `VERSION`, the single source of the version reported by the MCP server (a test checks it against `package.json`).
- **`src/server.ts`**: Exports `createServer(client, logger, options)`, a factory that registers tools and 2 resources against the injected client and logger. Each tool is registered with `registerTool`, a title and MCP annotations. `create_ticket` and `update_ticket` are registered only if `options.enableWriteTools` is true, so the default is 13 read-only tools. Keeping registration independent of module-level globals allows the server to be instantiated against mock clients in tests (see `src/server.test.ts`, which drives the server over an `InMemoryTransport`).
- **`src/validation.ts`**: Shared Zod schemas. `dateSchema` accepts only calendar-valid `YYYY-MM-DD` or ISO 8601 values (offsets are validated). `isValidRange` checks `from <= to`; datetimes without an offset are treated as UTC.
- **`src/toolResult.ts`**: `jsonResult` and `capText` cap tool and resource output at 200,000 characters and append a truncation note.

## 🏗️ Modular Client Design

The API client is structured into specialized domain modules. All of them share one `HttpSession`.

```mermaid
graph TD
    Client[VcomClient Facade]
    Session[HttpSession<br/>one instance]
    Systems[SystemsClient]
    Measurements[MeasurementsClient]
    Tickets[TicketsClient]
    Base[BaseClient<br/>thin wrapper]
    API[(MeteoControl VCOM API)]

    Client -->|creates| Session
    Client --> Systems
    Client --> Measurements
    Client --> Tickets

    Systems -.extends.-> Base
    Measurements -.extends.-> Base
    Tickets -.extends.-> Base

    Systems -->|same session| Session
    Measurements -->|same session| Session
    Tickets -->|same session| Session

    Session -->|login, throttle, retry| API
```

- **VcomClient**: Facade. Its constructor creates one `HttpSession` and passes it to `SystemsClient`, `MeasurementsClient` and `TicketsClient`. It exposes their methods as one interface for the MCP server.
- **BaseClient**: A thin base class. It forwards `_get`, `_post` and `_patch` to the session and provides URL encoding. It holds no state.
- **Domain Clients**: Each client handles a subset of the VCOM API. `MeasurementsClient.getMeasurements` keeps only entries of the requested `systemKey` and maps non-numeric values to `null`.

## 🔌 HttpSession

`src/api/HttpSession.ts` owns everything that must exist once per process:

- **Axios instance** with the `X-API-KEY` header, a request timeout, and `maxContentLength`/`maxBodyLength` set to `maxResponseBytes` (default 20,000,000 bytes).
- **Access token and login.** A request interceptor calls `ensureAuthenticated()` before every request except `/login`. Concurrent callers share one in-flight login promise (single-flight), so parallel tool calls cause exactly one login. The login request uses the same `timeout`. A 401 from `/login` is reported as an invalid username or password. If credentials are empty, login throws an error that names the missing variables.
- **Token refresh.** On a 401 for any other request, the session clears the token (only if it is the token that request used), logs in again and replays the request once.
- **Global throttle.** See below. Because the session is shared, the 1 request/second limit applies across all sub-clients. Regular requests and their retries are throttled. Login requests and the single replay after a 401 are not throttled.
- **Retry policy.** See below.

### Retry policy

`maxRetries` (default 3) is the total number of attempts. Each attempt passes through the throttle.

| Method | Retried on | Not retried on |
|--------|-----------|----------------|
| `GET` | Network errors (no response); status in `retryStatusCodes` (default 429, 500, 502, 503, 504) | Other status codes (for example 400, 403, 404) |
| `PATCH` | Same as `GET` | Same as `GET` |
| `POST` | Status 429 only | Network errors, timeouts, 5xx. The server may already have processed the request. |

A 429 means the server did not process the request, so `POST` is retried on 429 regardless of `retryStatusCodes`.

A response larger than `maxResponseBytes` is never retried (axios reports it as `ERR_BAD_RESPONSE` without a response). The tool error tells the LLM to narrow the date range.

Backoff delay: `retryBaseDelay * 2^(attempt-1)` with +-25% jitter, capped at 30 seconds. This keeps `create_ticket` (`POST`) from creating duplicate tickets after a timeout.

## ⚡ Throttling & Performance

To comply with the MeteoControl API rate limits (default 1 request every 2 seconds; the per-minute and per-day limits depend on the API plan) while still allowing parallelized workflows, we use a "Next-Available-Slot" queuing system.

### How it works:
1. When multiple requests are triggered (e.g., via `Promise.all`), they all call the `throttle()` method in `HttpSession`.
2. The `throttle()` method calculates the exact timestamp the next request is allowed to start based on `lastRequestTime + minInterval`.
3. It updates `lastRequestTime` immediately and returns a timer promise.
4. This allows multiple requests to overlap in time: Request 2 can start its request phase exactly `minInterval` after Request 1 started, regardless of whether Request 1 has finished.

### Rate limit headers:
- After every response `HttpSession` reads the `X-RateLimit-*` headers (`src/api/rateLimit.ts`).
- If `X-RateLimit-Remaining-Minute` is `0`, no request starts before `X-RateLimit-Reset-Minute` (wait capped at 65 seconds). Callers that are already queued wait too.
- On 429 with `X-RateLimit-Remaining-Day: 0`, the request fails with `QuotaExhaustedError` and is not retried. The tool error names the reset time.
- On any other 429, the retry waits for the minute reset. Without the header, the exponential backoff applies.

### Result:
For tools like `get_measurements` with multiple types, this reduces total latency by roughly 15-20% compared to a strictly sequential "Wait-for-Finish" approach.

## 🔒 Security & Sanitization

Security is a primary concern for MCP servers that interact with external APIs.

- **Write tools opt-in**: Tools that change VCOM data (`create_ticket`, `update_ticket`) are not registered unless `METEOCONTROL_ENABLE_WRITE_TOOLS=true`.
- **Zod Validation**: Every incoming tool call is validated against a strict Zod schema (`src/server.ts`, `src/validation.ts`).
- **Output cap**: Tool and resource output is limited to 200,000 characters (`src/toolResult.ts`).
- **Response size limit**: The HTTP client rejects API responses larger than `maxResponseBytes`.
- **Error Sanitization**: We use `sanitizeErrorMessage` and `getSafeErrorMessage` to ensure that API error details (like internal paths or full stack traces) never leak into the LLM's context.
- **Audit Logging**: Tool and resource accesses are logged to stderr (on by default; `ENABLE_AUDIT_LOG=false` disables it). Parameter names containing `key` or `secret` are redacted.

## 🧪 Testing Strategy

The project uses [Jest](https://jestjs.io/) for both unit and performance testing.
- **Unit Tests**: Mock Axios to verify client logic, encoding, and error handling.
- **Coverage**: `npm run test:ci` runs Jest with coverage thresholds (statements 75%, branches 70%, functions 80%, lines 75%).
- **Smoke check**: `npm run smoke` runs a read-only check against the live API. It prints only counts and is not part of CI.
- **Performance Tests**: Verify that the throttling logic correctly queues requests and measures the resulting latency.
