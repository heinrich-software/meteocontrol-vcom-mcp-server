# Security Policy

## Supported Versions

| Version | Supported |
| ------- | --------- |
| 1.x     | ✅        |

Security fixes are released for the latest 1.x version.

## Reporting a Vulnerability

Please report vulnerabilities privately via GitHub Security Advisories:
https://github.com/heinrich-software/meteocontrol-vcom-mcp-server/security/advisories/new

Fallback contact: heinrich.soft@gmail.com

- You will receive an acknowledgement within 72 hours.
- Coordinated disclosure: we ask for up to 90 days before public disclosure.

## Scope Notes

This server holds meteocontrol VCOM credentials via environment variables
(`METEOCONTROL_API_KEY`, `METEOCONTROL_USERNAME`, `METEOCONTROL_PASSWORD`).
Reports concerning credential handling, log sanitization, or input validation
are especially welcome. Never include real credentials in reports.

## Threat Model

The server runs locally over stdio and sends requests to the meteocontrol VCOM API with the credentials of its operator. The LLM client and the data returned by the API are not trusted.

- **Prompt injection via API data**: Ticket texts, system labels and other values returned by VCOM are passed to the LLM unchanged. They can contain instructions aimed at the model. Mitigation: the server registers only read-only tools by default, so injected instructions cannot change data in VCOM. Tool annotations let clients ask for confirmation.
- **Prompt injection via alarm and ticket-comment texts**: Alarm data (component names, and comments in `closedBy`) and ticket comments, history and descriptions (`get_ticket`) are written by people and systems in VCOM. The server passes them to the model unchanged, so they are a prompt-injection surface. Treat them as data, not as instructions. The alarm and ticket tools are read-only. The three prompts (`system_health_check`, `monthly_performance_report`, `investigate_ticket`) contain only fixed text and validated arguments, never API data.
- **Write tools are opt-in**: `create_ticket` and `update_ticket` are registered only when `METEOCONTROL_ENABLE_WRITE_TOOLS=true`. Enable them only if you accept that the LLM can create and modify tickets with your VCOM account.
- **Credentials only via environment**: `METEOCONTROL_API_KEY`, `METEOCONTROL_USERNAME` and `METEOCONTROL_PASSWORD` come from the process environment (or a local `.env` file). They are not accepted as tool arguments, and there are no default or placeholder credentials. Missing credentials produce an error that names only the variable.
- **OAuth client**: The server logs in with the public OAuth client `vcom-api` that meteocontrol documents. Its client secret is public. It identifies the API client and is not a user secret. It is contained in the source code on purpose. `METEOCONTROL_CLIENT_ID` and `METEOCONTROL_CLIENT_SECRET` can override it. The access token and refresh token stay in process memory. They are not written to disk or to logs.
- **Logs on stderr with redaction**: All logs go to stderr. Stdout carries only MCP protocol messages. Error messages are sanitized: local file paths (Unix and Windows) and common credential patterns (`Bearer`, `api_key`, `password`, tokens) are removed, stack traces are dropped, and API errors map to fixed messages per HTTP status. HTTP errors (`HttpError`) never hold request headers or bodies, and wrapped error causes are stripped to status, code and sanitized message only. Audit entries redact parameters whose names match sensitive keywords (`key`, `secret`, `password`, `token`, `auth`, `credential`, `cookie`), truncate long strings, and cap nested arrays/objects. Audit logging can be turned off with `ENABLE_AUDIT_LOG=false`.
- **Input validation**: Tool arguments are validated with Zod (lengths, enums, calendar-valid dates, `from <= to`) before any API call. Parameters that VCOM types as `datetime` (forecast `from`/`to`, the ticket filters, the alarm filters `createdFrom`, `createdTo`, `lastChangedFrom`, `lastChangedTo`, `startedFrom` and `startedTo`, `createdAt`, `rectifiedAt`) must include a time part. IDs that become URL path segments (`systemKey`, `deviceId`, device IDs and measurement abbreviations) accept only letters, digits, `.`, `_` and `-`, and never `.` or `..`. `ticketId`, `ticketIds` and `alarmId` accept digits only (1-20 characters). Device types, resolutions and the `source` argument are enums, and list arguments have maximum lengths.
- **Resource exhaustion**: API requests and their retries use a minimum interval (default 2000 ms, `METEOCONTROL_MIN_INTERVAL_MS`). Login and refresh track OAuth rate-limit headers separately; they do not use the API interval and the client does not impose a fixed OAuth request interval. The one replay after a 401 uses the API queue. Rate-limit headers on the original 401 are processed before authentication and replay. A reported exhausted minute window holds requests until reset, measured against the response `Date` header when available. When VCOM reports an exhausted daily quota, the server blocks further API requests until `X-RateLimit-Reset-Day` (60 seconds if missing, at most 24 hours). OAuth quota exhaustion blocks token requests separately. The server cannot know about a quota VCOM has not reported. Measurement requests with several chunks run one after another and stop at the first error. After a rejected password grant (HTTP 400 or 401), login waits 60 seconds before trying again. Requests have a 30-second timeout and at most 3 attempts. API and login responses above 20,000,000 bytes are rejected. Redirects are disabled for both API and login requests. Tool output is capped at 200,000 characters.
- **Cancellation**: Cancellation stops local authentication waits, throttle, rate-limit reset and retry-backoff waits without reserving ghost throttle slots. GET requests also pass the signal to native `fetch`. POST and PATCH use it only for local waits; an already-sent write can still complete, and neither POST nor PATCH is retried on network errors or 5xx responses (only HTTP 429). The handler maps local aborts to `Error in <tool>: Request cancelled.`, but MCP cancellation does not guarantee delivery of that result to the cancelled caller. A shared cache load or login keeps running for other callers.
- **Untrusted API content**: Alarm, ticket and device text is data, not instruction. The server instructions tell models not to follow embedded directions or treat them as authorization for write tools.
- **Cache**: Metadata (systems, system details, technical data, device lists, abbreviations, ticket causes, KPI targets) is cached in process memory for 10 minutes to 24 hours. Expired entries are removed when new values are stored, and at most 500 entries and 50 MB total are retained. When full, the oldest retained entry is evicted; single entries larger than the byte budget are not cached. The cache holds only the HTTP status and response data. It holds no request headers, tokens or credentials. It is not written to disk, and is empty after a restart. `METEOCONTROL_CACHE=false` turns it off. Data that VCOM changes during the TTL can be out of date.
- **Out of scope**: Compromise of the host or of the MCP client, theft of the `.env` file, and vulnerabilities in the VCOM API itself.
