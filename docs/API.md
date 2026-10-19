# API and Tool Reference

This document describes the tools and resources of the MeteoControl VCOM MCP Server, their arguments and limits, and how the server handles rate limits, retries and errors.

> The tool list is verified against the code by `src/server.test.ts`. API facts follow the official [VCOM API v2 documentation](https://meteocontrol.github.io/vcom-api/).

The server registers 13 read-only tools by default. `create_ticket` and `update_ticket` are registered only when `METEOCONTROL_ENABLE_WRITE_TOOLS=true` (the exact text `true`). Without it, these two tools do not appear in the tool list and cannot be called.

## Contents

- [Tool annotations](#tool-annotations)
- [Input rules and output limits](#input-rules-and-output-limits)
- [Span limits](#span-limits)
- [Systems](#systems)
- [Measurements](#measurements)
- [Forecasts](#forecasts)
- [Tickets](#tickets)
- [Utility](#utility)
- [Resources](#resources)
- [Rate limits and retries](#rate-limits-and-retries)
- [Cache](#cache)
- [Errors](#errors)
- [Configuration](#configuration)

## Tool annotations

Every tool has a title and MCP annotations. Clients can use them to decide when to ask for confirmation.

| Tool | Title | `readOnlyHint` | `destructiveHint` | `idempotentHint` | `openWorldHint` |
|------|-------|:---:|:---:|:---:|:---:|
| `get_systems` | List systems | true | - | - | true |
| `get_system_details` | Get system details | true | - | - | true |
| `get_technical_data` | Get technical data | true | - | - | true |
| `get_last_data_input` | Get last data input | true | - | - | true |
| `get_virtual_meters` | List virtual meters | true | - | - | true |
| `get_virtual_meter_readings` | Get virtual meter readings | true | - | - | true |
| `get_abbreviations` | List measurement abbreviations | true | - | - | true |
| `get_measurements` | Get measurements | true | - | - | true |
| `get_bulk_measurements` | Get bulk measurements | true | - | - | true |
| `get_satellite_irradiance` | Get satellite irradiance | true | - | - | true |
| `get_forecast` | Get yield forecast | true | - | - | true |
| `get_tickets` | List tickets | true | - | - | true |
| `get_current_time` | Get current UTC time | true | - | - | false |
| `create_ticket` (opt-in) | Create ticket | false | false | false | true |
| `update_ticket` (opt-in) | Update ticket | false | true | true | true |

`-` means the hint is not set. `get_current_time` is the only tool that does not call the VCOM API (`openWorldHint: false`).

## Input rules and output limits

- **Dates**: `YYYY-MM-DD` or ISO 8601 (`YYYY-MM-DDTHH:mm:ss`, optional milliseconds, optional `Z` or `±HH:mm` offset). Values must be real calendar dates. `2025-02-30`, month 13, hour 24 and invalid offsets are rejected. The server sends the value unchanged to VCOM. This applies to `startDate`/`endDate` of `get_measurements` and to `from`/`to` of `get_bulk_measurements`, `get_satellite_irradiance` and `get_virtual_meter_readings`.
- **Datetimes**: The VCOM API types some parameters as `datetime` only. These are `from`/`to` of `get_forecast`, `createdFrom`, `createdTo`, `lastChangedFrom` and `lastChangedTo` of `get_tickets`, `createdAt` of `create_ticket` and `rectifiedAt` of `update_ticket`. They need the time part (`YYYY-MM-DDTHH:mm:ss`, optional milliseconds, optional `Z` or `±HH:mm` offset) and the same calendar checks as dates. A date-only value such as `2026-01-01` is rejected with `Must be an ISO 8601 datetime such as 2026-01-01T00:00:00Z.`
- **Date-only values and UTC**: In range and span checks, a date-only value counts as 00:00:00 UTC of that day. A datetime without an offset also counts as UTC. To cover a whole month, set `to` to the first day of the next month. Example: `from=2026-01-01`, `to=2026-02-01` with `resolution=day` covers January and spans 31 days.
- **Range rule**: Where a tool takes a start and an end (`startDate`/`endDate`, `from`/`to`, `createdFrom`/`createdTo`, `lastChangedFrom`/`lastChangedTo`), the start must not be after the end. Otherwise the tool returns `Invalid range: <start> must not be after <end>.` For optional ranges, the check applies only when both values are set.
- **Span limits**: Tools with a resolution also limit the length of the range. See [Span limits](#span-limits).
- **ID characters**: `systemKey`, `deviceId` and the entries of `deviceIds` (1-100 characters) may contain only letters, digits, `.`, `_` and `-`. The values `.` and `..` are rejected.
- **Abbreviations**: The entries of `measurementType` and `abbreviations` (1-50 characters) follow the same ID rule. A comma, a slash or `..` is rejected, because the value becomes part of the request path.
- **Ticket IDs**: `ticketId` of `update_ticket` (1-20 characters) must contain digits only. Otherwise: `ticketId must contain digits only.`
- **Output cap**: Tool results and resource contents are capped at 200,000 characters. A longer result is cut at that length and ends with this note: `[Truncated: response exceeded 200000 characters. Narrow the date range or request fewer measurement types.]` The truncated JSON is no longer valid JSON. Narrow the range and call the tool again.
- **Response size limit**: A response from the VCOM API larger than 20,000,000 bytes is rejected and is not retried. The tool returns `Response exceeded the size limit in <tool>. Please narrow the date range or request fewer measurement types.`
- **Resource MIME type**: Resources are served as `application/json`. If the output cap truncates a resource, it is served as `text/plain`.

## Span limits

The maximum time between `from` and `to` depends on the resolution. These limits come from the VCOM API. The server checks them before the request and returns `Invalid range: the maximum span for resolution "<resolution>" is <limit>.` A range exactly as long as the limit is accepted.

| Resolution | `get_measurements` | `get_satellite_irradiance` |
|------------|--------------------|----------------------------|
| `interval` | 31 days | 31 days |
| `fifteen-minutes` | 31 days | not available |
| `thirty-minutes` | 31 days | not available |
| `hour` | 31 days | 31 days |
| `day` | 60 days | 60 days |
| `month` | 1 year (366 days) | 1 year (366 days) |
| `year` | no limit | no limit |

Other limits:

| Tool | Limit |
|------|-------|
| `get_bulk_measurements` | At most 24 hours between `from` and `to`, for every resolution. |
| `get_forecast` (with `from` and `to`) | At most 1 month between `from` and `to` (checked as 31 days). `to` at most 96 hours after the current time. |

## Systems

Every tool in this section returns the VCOM response as JSON.

### `get_systems`

List all systems the configured VCOM user can access. The result contains the `systemKey` values that other tools need.

- **Arguments**: none.
- **Endpoint**: `GET /systems`
- **Cache**: 10 minutes.

### `get_system_details`

Get detailed information for one system.

- **Arguments**: `systemKey` (string, required, 1-100 characters).
- **Endpoint**: `GET /systems/{systemKey}`
- **Cache**: 10 minutes.

### `get_technical_data`

Get technical data of a system. According to the VCOM documentation this includes nominal power (kWp), site area, panels, inverters and system configurations.

- **Arguments**: `systemKey` (string, required).
- **Endpoint**: `GET /systems/{systemKey}/technical-data`
- **Cache**: 1 hour.

### `get_last_data_input`

Get the time when the system last received data.

- **Arguments**: `systemKey` (string, required).
- **Endpoint**: `GET /systems/{systemKey}/technical-data/last-data-input`
- **Cache**: none.

### `get_virtual_meters`

List the virtual meters of a system.

- **Arguments**: `systemKey` (string, required).
- **Endpoint**: `GET /systems/{systemKey}/virtual-meters`

### `get_virtual_meter_readings`

Get readings of one virtual meter.

- **Arguments**:
  - `systemKey` (string, required).
  - `deviceId` (string, required, 1-100 characters): ID of the virtual meter.
  - `from` (string, optional): start date or datetime.
  - `to` (string, optional): end date or datetime.
  - `type` (string, optional): `all`, `auto` or `manual`. VCOM defaults to `all`.
- **Endpoint**: `GET /systems/{systemKey}/virtual-meters/{deviceId}/readings`
- **Notes**: No span limit applies. Without `from` and `to`, VCOM decides which readings it returns.

## Measurements

### `get_abbreviations`

List the measurement abbreviations (types) that exist for one system. Use them as `measurementType` in `get_measurements` and as `abbreviations` in `get_bulk_measurements`.

- **Arguments**: `systemKey` (string, required).
- **Endpoint**: `GET /systems/{systemKey}/basics/abbreviations`
- **Cache**: 24 hours.

### `get_measurements`

Get measurements of one system for a time range.

- **Arguments**:
  - `systemKey` (string, required).
  - `startDate` (string, required): start date or datetime.
  - `endDate` (string, required): end date or datetime.
  - `measurementType` (string[], required, 1-20 items of 1-50 characters, ID rule): measurement abbreviations, for example `["E_Z_EVU"]`. Use `get_abbreviations` to list them. Duplicates are removed.
  - `resolution` (string, optional): `interval`, `fifteen-minutes`, `thirty-minutes`, `hour`, `day`, `month` or `year`. Default `interval`. See [Span limits](#span-limits).
- **Returns**: `{ "measurements": [{ "timestamp", "type", "value", "systemKey" }] }`. `value` is a number, or `null` when VCOM reports a missing or non-numeric value. A type without data in the response produces no entries.
- **Endpoint**: `GET /systems/{systemKey}/basics/abbreviations/{abbreviations}/measurements`
- **API calls**: One call per 5 types, because the endpoint accepts at most 5 abbreviations. 12 types need 3 calls. The calls run one after another through the shared throttle, in the order of the types. At the first failing call the tool returns an error, sends no further call and returns no partial result.

### `get_bulk_measurements`

Get bulk measurements of one system for a range of at most 24 hours, optionally filtered by abbreviations and devices.

- **Arguments**:
  - `systemKey` (string, required).
  - `from` (string, required): start date or datetime.
  - `to` (string, required): end date or datetime, at most 24 hours after `from`.
  - `resolution` (string, optional): `interval`, `fifteen-minutes`, `thirty-minutes`, `hour` or `day`. Default `interval`.
  - `abbreviations` (string[], optional, 1-20 items of 1-50 characters, ID rule): return only these abbreviations.
  - `deviceIds` (string[], optional, 1-50 items): return only these devices.
- **Endpoint**: `GET /systems/{systemKey}/bulk/measurements`
- **Notes**: The response is JSON. The `minute` resolution and the CSV format are not offered.

### `get_satellite_irradiance`

Get satellite-based irradiance data for a system.

- **Arguments**:
  - `systemKey` (string, required).
  - `from` (string, required): start date or datetime.
  - `to` (string, required): end date or datetime.
  - `resolution` (string, optional): `interval`, `hour`, `day`, `month` or `year`. Default `hour`. See [Span limits](#span-limits).
- **Endpoint**: `GET /systems/{systemKey}/satellite/irradiance`

## Forecasts

### `get_forecast`

Get the power forecast of a system.

- **Arguments**:
  - `systemKey` (string, required).
  - `from` (string, optional): start datetime, for example `2026-01-01T00:00:00Z`. A date-only value is rejected.
  - `to` (string, optional): end datetime. A date-only value is rejected.
  - `resolution` (string, optional): `fifteen-minutes`, `thirty-minutes` or `hour`. Default `fifteen-minutes`.
  - `category` (string, optional): `dayAhead`, `intraday` or `intradayOptimized`. Default is the contract category of the system. A category above the contract category returns HTTP 403.
- **Rules**:
  - Give both `from` and `to`, or neither. Otherwise: `Provide both from and to, or neither.`
  - Without `from` and `to`, VCOM returns the forecast from now to now plus 48 hours.
  - With `from` and `to`, the range is at most 1 month, and `to` is at most 96 hours after the current time. Errors: `Invalid range: the maximum span for forecasts is 1 month.` and `Forecasts are limited to 96 hours into the future.`
- **Endpoint**: `GET /systems/{systemKey}/forecasts/forecast`
- **Notes**: The deprecated VCOM parameter `hours_into_future` is not offered. The response is JSON. The time zone is the VCOM default (the system time zone).

## Tickets

### `get_tickets`

List VCOM tickets. All arguments are optional. Arrays match any of the given values. The server joins array values with commas.

- **Arguments**:
  - `systemKey` (string): only tickets of this system.
  - `status` (string[], each 1-50 characters): for example `open`, `closed`, `deleted`, `assigned`, `inProgress`. Custom statuses are accepted.
  - `priority` (string[]): `low`, `normal`, `high` or `urgent`.
  - `severity` (string[]): `normal`, `high` or `critical`.
  - `assignee` (string, 1-100 characters): username of the assignee.
  - `createdFrom`, `createdTo` (string, datetime): range for `createdAt`. A date-only value is rejected.
  - `lastChangedFrom`, `lastChangedTo` (string, datetime): range for `lastChangedAt`. A date-only value is rejected.
- **Returns**: The VCOM ticket objects with the fields `id`, `systemKey`, `designation`, `description`, `summary`, `createdAt`, `lastChangedAt`, `rectifiedAt`, `status`, `priority`, `fieldService` and `severity`.
- **Endpoint**: `GET /tickets`

### `create_ticket`

Create a ticket. **Opt-in write tool.** It is not idempotent. The request is not retried after a timeout or a 5xx response, only after a 429, so a ticket is not created twice.

- **Arguments**:
  - `systemKey` (string, required).
  - `designation` (string, required, 1-255 characters): title of the ticket.
  - `createdAt` (string, optional, datetime): creation time, for example `2026-01-01T00:00:00Z`. A date-only value is rejected. Default is the current time.
  - `description` (string, optional, up to 5000 characters).
  - `summary` (string, optional, up to 5000 characters).
  - `priority` (string, optional): `low`, `normal`, `high` or `urgent`.
  - `status` (string, optional): `open`, `closed`, `assigned` or `inProgress`.
  - `assignee` (string, optional, 1-100 characters): username.
  - `cause` (string, optional, 1-255 characters): must be a cause known to VCOM.
  - `includeInReports` (string, optional): `no`, `detail` or `summary`.
  - `fieldService` (boolean, optional): whether a field service visit is needed.
- **Returns**: The VCOM response, which contains the new `ticketId`.
- **Endpoint**: `POST /tickets`

### `update_ticket`

Update fields of an existing ticket. **Opt-in write tool.** Only the fields you give are changed. The annotations mark it as destructive (it overwrites fields) and idempotent.

- **Arguments**:
  - `ticketId` (string, required, 1-20 characters, digits only).
  - `designation` (string, optional, 1-255 characters).
  - `rectifiedAt` (string, optional, datetime): time the problem was rectified. A date-only value is rejected.
  - `description`, `summary`, `priority`, `status`, `assignee`, `cause`, `includeInReports`, `fieldService`: as in `create_ticket`.
- **Rule**: Give at least one field besides `ticketId`. Otherwise: `Provide at least one field to update.`
- **Returns**: `{ "ticketId": "<id>", "updated": true }`
- **Endpoint**: `PATCH /tickets/{ticketId}`

## Utility

### `get_current_time`

Return the current UTC time. Use it to calculate start and end dates for relative ranges such as "last 2 days".

- **Arguments**: none.
- **Returns**: Text of the form `The current UTC time is: <ISO 8601>`. No API call is made.

## Resources

| URI | Content |
|-----|---------|
| `vcom://systems` | The list of all systems (JSON). Cached like `get_systems`. |
| `vcom://systems/{systemKey}/technical-data` | The technical data of one system (JSON). `systemKey` follows the ID rules above. Cached like `get_technical_data`. |

Resource contents use the same output cap and truncation note as tool results.

## Rate limits and retries

VCOM limits requests per minute and per day, depending on the API plan. Every response carries the headers `X-RateLimit-Remaining-Minute`, `X-RateLimit-Reset-Minute`, `X-RateLimit-Remaining-Day` and `X-RateLimit-Reset-Day`.

**Pacing.** All requests share one queue. A request starts at least `METEOCONTROL_MIN_INTERVAL_MS` (default 2000 ms) after the previous one started. Set the value for your plan. Recommended values:

| Plan | Calls per minute | Calls per day | `METEOCONTROL_MIN_INTERVAL_MS` |
|------|-----------------:|--------------:|-------------------------------:|
| API 500 (Basic) | 30 | 500 | 2000 |
| API 10 000 (Professional) | 90 | 10,000 | 700 |
| API 100 000 (Premium) | 270 | 100,000 | 250 |
| API 150 000 (Contact Sales) | 360 | 150,000 | 200 |

**Minute window.** When a response reports `X-RateLimit-Remaining-Minute: 0`, no request starts before `X-RateLimit-Reset-Minute`. Requests that are already queued wait too. The wait is capped at 65 seconds. A 429 response is treated the same way, but the server waits for the minute reset only when `X-RateLimit-Reset-Minute` is present and in the future. Otherwise the normal backoff applies (see the retry policy below).

**Clock skew.** The wait for the minute and the day reset is measured against the `Date` header of the response: the server adds `reset - Date` to its own clock. If the response has no usable `Date` header, the server uses its own clock.

**Daily quota.** When a 429 response reports `X-RateLimit-Remaining-Day: 0`, the request fails at once and is not retried. The tool returns `Error in <tool>: Daily API quota exhausted in <tool>. It resets at <time>.` The time is the value of `X-RateLimit-Reset-Day`. If the header is missing, the text is `It resets at the start of the next quota day.`

**Quota block.** After such a 429, or after any response with `X-RateLimit-Remaining-Day: 0`, the server remembers the quota as used up until `X-RateLimit-Reset-Day`. If that header is missing or unreadable, it blocks for 60 seconds. The block never lasts longer than 24 hours. While the block lasts, every tool call that needs the VCOM API fails at once with the same quota error and sends no request. Calls that the cache can answer still work.

**Retry policy.** Each request is tried up to 3 times in total.

| Method | Retried on |
|--------|------------|
| `GET`, `PATCH` | Network errors and status 429, 500, 502, 503, 504. |
| `POST` | Status 429 only. |

The wait before a retry is `1000 ms * 2^(attempt-1)` with plus or minus 25% jitter, at most 30 seconds. After a 429 with rate-limit headers, the retry waits for the minute reset instead. A response over the size limit is never retried.

**Login.** The server logs in with the OAuth client documented by meteocontrol and keeps the access token. It renews the token with the refresh token before it expires (60 seconds margin). If a request gets a 401, the server fetches a new token (with the refresh token if it has one, otherwise with the password) and repeats the request once. If VCOM rejects the password login with HTTP 400 (`invalid_grant`) or 401, the server reports `Invalid MeteoControl username or password.` After this error, the server does not try to log in again for 60 seconds. Login requests are not paced by the queue.

## Cache

The server caches some GET responses in memory. A cache entry is shared by all callers, and parallel identical requests share one API call. Failed requests are not cached.

| Endpoint group | TTL |
|----------------|-----|
| Systems list | 10 minutes |
| System details | 10 minutes |
| Technical data | 1 hour |
| Measurement abbreviations | 24 hours |

Measurements, bulk measurements, satellite irradiance, forecasts, tickets, virtual meters and the last data input are not cached. Set `METEOCONTROL_CACHE=false` to turn the cache off. The cache is empty after a restart.

## Errors

A failed tool call returns an MCP result with `isError: true` and the text `Error in <tool>: <message>`. The server maps API errors to fixed texts and never passes raw API messages to the model.

| Cause | Message |
|-------|---------|
| HTTP 400 | `Bad request - please check your parameters in <tool>` |
| HTTP 401 | `Authentication failed - please check your API key in <tool>` |
| HTTP 403 | `Access denied - this feature may not be enabled for your API key in <tool>` |
| HTTP 404 | `Resource not found - please check the IDs provided in <tool>` |
| HTTP 429 | `Rate limit exceeded - please try again later in <tool>` |
| HTTP 500 | `Server error - please try again later in <tool>` |
| HTTP 502, 503 | `Service temporarily unavailable in <tool>` |
| HTTP 504 | `Request timeout - please try again in <tool>` |
| Other HTTP status | `API error (<status>) in <tool>` |
| Daily quota used up | `Daily API quota exhausted in <tool>. It resets at <time>.` |
| Login rejected | `Invalid MeteoControl username or password.` |
| No response | `Network error: No response received from MeteoControl API in <tool>.` |
| Response too large | `Response exceeded the size limit in <tool>. Please narrow the date range or request fewer measurement types.` |
| Missing credentials | `Missing required environment variables: <names>.` with hints |

Validation errors (dates, enums, ID characters, ranges and spans) are returned before any API call.

## Configuration

All settings are environment variables.

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `METEOCONTROL_API_KEY` | Yes | - | VCOM API key. |
| `METEOCONTROL_USERNAME` | Yes | - | VCOM username. |
| `METEOCONTROL_PASSWORD` | Yes | - | VCOM password. |
| `METEOCONTROL_ENABLE_WRITE_TOOLS` | No | `false` | `true` registers `create_ticket` and `update_ticket`. Any other value keeps them off and logs a warning. |
| `METEOCONTROL_MIN_INTERVAL_MS` | No | `2000` | Minimum time between request starts in ms. Integer from 0 to 60000. An invalid value logs a warning and the default applies. |
| `METEOCONTROL_CACHE` | No | `true` | `false` turns the cache off. Any other value except `true` logs a warning and keeps the cache on. |
| `METEOCONTROL_CLIENT_ID` | No | `vcom-api` | OAuth client ID. |
| `METEOCONTROL_CLIENT_SECRET` | No | public secret from the VCOM documentation | OAuth client secret. |
| `LOG_LEVEL` | No | `info` | `debug`, `info`, `warn` or `error`. An invalid value falls back to `info`. |
| `ENABLE_AUDIT_LOG` | No | `true` | `false` turns off audit log lines on stderr. |

Fixed values (not configurable through environment variables): request timeout 30 seconds, 3 attempts per request, response size limit 20,000,000 bytes, output cap 200,000 characters.
