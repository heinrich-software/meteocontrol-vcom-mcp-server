# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.1.3] - 2026-12-30

### Security
- Reduced total production dependencies (direct + transitive) from 103 packages to 4 (`@modelcontextprotocol/server`, `@modelcontextprotocol/core`, `@opentelemetry/api`, `zod`), removing `express`, `hono`, `qs`, `object-inspect`, `ajv`, `cross-spawn`, `axios` and `dotenv` from the published runtime tree.

### Changed
- Migrated from `@modelcontextprotocol/sdk` v1 to modular `@modelcontextprotocol/server@2.6.0` (with `@modelcontextprotocol/client@2.6.0` as devDependency only).
- Replaced `axios` with Node.js native `fetch` in `HttpSession`, enforcing streaming response-byte limits (`ReadableStream`), `redirect: "manual"`, SSRF path guards and secret-free `HttpError` objects.
- Replaced `dotenv` with a zero-dependency `.env` loader (`src/utils/envFile.ts`).
- Added a `Contributors` section in `README.md` and `contributors` metadata in `package.json` for AlpFrost AI and Privabo GmbH.

## [1.1.2] - 2026-12-30

### Changed
- Release workflow now publishes through GitHub Actions using npm OIDC trusted publishing and staged publishing (`npm stage publish --access public` with pinned `npm@11.19.0`), triggered on published GitHub releases with provenance attestation.
- Clarified optional prerequisite steps (VCOM API key and Node.js 22+ check) and client setup notes in `docs/GETTING_STARTED.md`.

## [1.1.1] - 2026-12-30

### Changed
- Updated dependencies to the latest compatible releases: MCP SDK 1.32.3, axios 1.23.0, dotenv 18.0.9, Zod 4.6.7, TypeScript 6.0.3, ESLint 10.13.0, Jest 30.5.2, Prettier 3.9.10 and lint-staged 17.6.0.
- Node.js 22 or newer is now required. CI tests Node.js 22 and 24.
- TypeScript now targets ES2022, which Node.js 22 supports; `tsconfig.build.json` scopes build types to `node`.
- `prepublishOnly` runs the production dependency audit before the checks and the build.
- `PATCH` requests now follow the conservative write retry policy (HTTP 429 only, no retries on network errors or 5xx).
- Cancellation now also aborts callers waiting on shared OAuth authentication and no longer leaves ghost slots in the throttle queue.
- `TtlCache` now enforces a 50 MB total byte budget in addition to the 500-entry limit.
- `MeasurementsClient` uses strict numeric parsing (`Number`) instead of `parseFloat` so non-numeric strings with leading digits map to `null`.
- `.env` loading checks the current working directory first before falling back to the package root, and startup logs no longer emit local filesystem paths.

### Security
- Production dependencies no longer report advisories: `npm audit --omit=dev` returns 0 vulnerabilities.
- Updated `@modelcontextprotocol/sdk`, `axios`, `cross-spawn`, `hono`, `@hono/node-server`, `zod`, `body-parser` and `fast-uri` to patched releases.
- Wrapped error `cause` objects are sanitized to status, code and redacted message only, never retaining raw Axios request configs, tokens or credentials.
- Bounded `get_tickets` array filters (`status`, `priority`, `severity`) and rejected commas/control characters in `status`.
- Unified MCP resource error handling with `mapApiError` and prevented plaintext `systemKey` logging in resource audit entries.
- Fixed `withAuditLog` to record `status: "error"` for tool error results, expanded `sanitizeParams` recursively and broadened `sanitizeErrorMessage` redaction for Windows/macOS paths and credential tokens.

## [1.1.0] - 2026-10-19

### Added
- Device tools for all 8 device types (`inverters`, `sensors`, `meters`, `statuses`, `stringboxes`, `trackers`, `batteries`, `power-plant-controllers`): `get_devices` (list, or one device with `deviceId`), `get_device_abbreviations`, `get_device_measurements` (up to 10 devices and 5 abbreviations) and `get_device_bulk_measurements` (at most 24 hours). Device measurement tools also accept the `minute` resolution (1 day span, blue'Log XM/XC with firmware 2.0 or higher). System and device bulk tools accept `minute` too, with the same logger/firmware restriction and a maximum 24-hour range. Status devices allow 24 hours and no resolution.
- Analytics tools: `get_simulation` (expected, min and max yield), `get_inverter_pr` (performance ratio per inverter), `get_kpi_targets` (monthly PR or availability targets), `get_environmental_savings` (CO2 or tree equivalents) and `get_yield_projection` (long-term specific energy yield per month).
- Portfolio tools: `get_portfolio_abbreviations` and `get_portfolio_measurements` (all systems in one call, grouped by `systemKey`).
- Alarm tools: `get_alarms` (filters for system, status, severity, type, component, ticket and `createdAt`, `lastChangedAt`, `startedAt` ranges; returns at most the 1000 most recently updated alarms) and `get_alarm`.
- Ticket tools: `get_ticket` (optional `include` of `comments`, `history`, `outage` and `yieldLosses`) and `get_ticket_causes` (valid values for the `cause` field of the write tools).
- Server instructions: the server sends usage instructions to the client at initialization (where to find IDs, span limits, how to read PR and availability, quota advice).
- Prompts: `system_health_check`, `monthly_performance_report` and `investigate_ticket` give a model a ready-made list of tool calls.
- Request cancellation: when the client cancels a request, waits, retries and HTTP requests stop, and the tool returns `Request cancelled in <tool>.`

### Changed
- `get_abbreviations` and `get_measurements` take a `source` argument: `basics` (default, measured values) or `calculations` (VCOM-calculated values such as `PR`, `VFG` and `E_N`, only in `day`, `month` or `year` resolution).
- Tool descriptions and error texts guide the model: the first sentence says what the tool returns, the second says where its inputs come from, and span errors name the fix. A span error for bulk and status requests says "Split the range." because a coarser resolution does not lift their limit.
- The cache stores only the HTTP status and the response data of a call, not the full HTTP response. It now also holds device lists, device abbreviations, calculation and portfolio abbreviations, ticket causes and KPI targets.

### Fixed
- A later response can no longer shorten a daily quota block that is still running: the block only grows, up to its limit of 24 hours.
- The system bulk measurement tool accepts the documented `minute` resolution, limited to one day and supported blue'Log firmware.
- Expired cache entries are removed on writes, and the cache retains at most 500 entries.
- The login request now uses the configured response-size limits and does not follow redirects.
- The request smoke check now covers the expanded read-only calls and fails on unexpected errors from optional features.

## [1.0.0] - 2026-10-19

Initial public release.

### Features
- Systems: `get_systems`, `get_system_details`, `get_technical_data`, `get_last_data_input`.
- Measurements: `get_abbreviations` (per system), `get_measurements` (per-system basics endpoint with `resolution`, up to 5 types per API call, sent one after another and stopped at the first error, span limits per resolution), `get_bulk_measurements` (at most 24 hours, with `resolution`, `abbreviations` and `deviceIds`), `get_satellite_irradiance` (resolutions `interval`, `hour`, `day`, `month`, `year`).
- Forecasts: `get_forecast` with `from`/`to`, `resolution` and `category` (up to 96 hours into the future, at most 1 month per request).
- Tickets: `get_tickets` with VCOM field names and filters (`status`, `priority`, `severity`, `assignee`, `createdAt` and `lastChangedAt` ranges). Opt-in write tools `create_ticket` and `update_ticket`.
- Virtual meters: `get_virtual_meters`, `get_virtual_meter_readings`.
- Utility: `get_current_time`.
- Resources: `vcom://systems` and `vcom://systems/{systemKey}/technical-data`.
- Configuration through environment variables, including `METEOCONTROL_MIN_INTERVAL_MS`, `METEOCONTROL_CACHE` and the optional OAuth client override `METEOCONTROL_CLIENT_ID` / `METEOCONTROL_CLIENT_SECRET`.
- Getting started guide for VCOM users, API reference and architecture documentation.

### Security
- Read-only by default: `create_ticket` and `update_ticket` are registered only when `METEOCONTROL_ENABLE_WRITE_TOOLS=true`.
- Input validation with Zod: calendar-valid dates, `from <= to`, enums, length limits, and ID characters restricted to letters, digits, `.`, `_` and `-` (no path traversal). This includes measurement abbreviations. `ticketId` accepts digits only. Parameters that VCOM types as `datetime` (forecast `from`/`to`, ticket filters, `createdAt`, `rectifiedAt`) reject date-only values.
- Sanitized errors: file paths and stack traces are removed, and API errors map to fixed messages per HTTP status.
- Audit log of tool and resource calls on stderr. Parameters whose names contain `key` or `secret` are redacted.
- No default credentials. A missing credential produces an error that names the variable.

### Reliability
- One shared HTTP session: one login, one request throttle and one retry policy for all API calls.
- OAuth token refresh with the refresh token, an expiry margin of 60 seconds, a single login for concurrent requests, and a 60-second cooldown after invalid credentials (HTTP 400 or 401 on the password grant).
- Rate-limit handling from the `X-RateLimit-*` headers. A used-up minute window holds back all queued requests until the reset. A 429 waits for the minute reset only when `X-RateLimit-Reset-Minute` is present and in the future, otherwise the backoff applies. Resets are measured against the `Date` header of the response. An exhausted daily quota (a 429, or any response with `X-RateLimit-Remaining-Day: 0`) fails fast with the reset time, and further requests are blocked without a request until the reset (60 seconds if the header is missing, at most 24 hours).
- Default request interval of 2000 ms, configurable from 0 to 60000 ms.
- In-memory cache for system metadata: systems and system details for 10 minutes, technical data for 1 hour, abbreviations for 24 hours. Disable it with `METEOCONTROL_CACHE=false`.
- Retry policy with exponential backoff and jitter: `GET` and `PATCH` are retried on network errors and on status 429, 500, 502, 503 and 504. `POST` is retried only on 429, so a ticket is not created twice.
- Limits: 30-second request timeout, 20,000,000 bytes per API response, 200,000 characters per tool or resource result.
