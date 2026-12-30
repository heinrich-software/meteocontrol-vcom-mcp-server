# API and Tool Reference

This document describes the tools and resources of the MeteoControl VCOM MCP Server, their arguments and limits, and how the server handles rate limits, retries and errors.

> The tool list is verified against the code by `src/server.test.ts`. API facts follow the official [VCOM API v2 documentation](https://meteocontrol.github.io/vcom-api/).

The server registers 28 read-only tools by default. `create_ticket` and `update_ticket` are registered only when `METEOCONTROL_ENABLE_WRITE_TOOLS=true` (the exact text `true`). Without it, these two tools do not appear in the tool list and cannot be called. The server also offers two resources and three prompts, and it sends usage instructions to the client.

## Contents

- [Tool annotations](#tool-annotations)
- [Input rules and output limits](#input-rules-and-output-limits)
- [Span limits](#span-limits)
- [Systems](#systems)
- [Devices](#devices)
- [Measurements](#measurements)
- [Forecasts](#forecasts)
- [Analytics](#analytics)
- [Portfolio](#portfolio)
- [Alarms](#alarms)
- [Tickets](#tickets)
- [Utility](#utility)
- [Resources](#resources)
- [Prompts and server instructions](#prompts-and-server-instructions)
- [Rate limits and retries](#rate-limits-and-retries)
- [Cancellation](#cancellation)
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
| `get_forecast` | Get power forecast | true | - | - | true |
| `get_tickets` | List tickets | true | - | - | true |
| `get_devices` | List devices | true | - | - | true |
| `get_device_abbreviations` | List device abbreviations | true | - | - | true |
| `get_device_measurements` | Get device measurements | true | - | - | true |
| `get_device_bulk_measurements` | Get device bulk measurements | true | - | - | true |
| `get_simulation` | Get simulated yield | true | - | - | true |
| `get_inverter_pr` | Get inverter performance ratio | true | - | - | true |
| `get_kpi_targets` | Get KPI targets | true | - | - | true |
| `get_environmental_savings` | Get environmental savings | true | - | - | true |
| `get_yield_projection` | Get yield projection | true | - | - | true |
| `get_portfolio_abbreviations` | List portfolio abbreviations | true | - | - | true |
| `get_portfolio_measurements` | Get portfolio measurements | true | - | - | true |
| `get_alarms` | List alarms | true | - | - | true |
| `get_alarm` | Get alarm | true | - | - | true |
| `get_ticket` | Get ticket | true | - | - | true |
| `get_ticket_causes` | List ticket causes | true | - | - | true |
| `get_current_time` | Get current UTC time | true | - | - | false |
| `create_ticket` (opt-in) | Create ticket | false | false | false | true |
| `update_ticket` (opt-in) | Update ticket | false | true | true | true |

`-` means the hint is not set. `get_current_time` is the only tool that does not call the VCOM API (`openWorldHint: false`).

## Input rules and output limits

- **Dates**: `YYYY-MM-DD` or ISO 8601 (`YYYY-MM-DDTHH:mm:ss`, optional milliseconds, optional `Z` or `±HH:mm` offset). Values must be real calendar dates. `2025-02-30`, month 13, hour 24 and invalid offsets are rejected. The server sends the value unchanged to VCOM. This applies to `startDate`/`endDate` of `get_measurements` and to `from`/`to` of all other tools with a time range, except the two cases below.
- **Date only (no time)**: `from` and `to` of `get_inverter_pr` must be `YYYY-MM-DD`. A value with a time part is rejected with `Must be a date in YYYY-MM-DD format.`
- **Datetimes**: The VCOM API types some parameters as `datetime` only. These are `from`/`to` of `get_forecast`, `createdFrom`, `createdTo`, `lastChangedFrom` and `lastChangedTo` of `get_tickets`, the six time filters of `get_alarms` (`createdFrom`, `createdTo`, `lastChangedFrom`, `lastChangedTo`, `startedFrom`, `startedTo`), `createdAt` of `create_ticket` and `rectifiedAt` of `update_ticket`. They need the time part (`YYYY-MM-DDTHH:mm:ss`, optional milliseconds, optional `Z` or `±HH:mm` offset) and the same calendar checks as dates. A date-only value such as `2026-01-01` is rejected with `Must be an ISO 8601 datetime such as 2026-01-01T00:00:00Z.`
- **Date-only values and UTC**: In range and span checks, a date-only value counts as 00:00:00 UTC of that day. A datetime without an offset also counts as UTC. To cover a whole month, set `to` to the first day of the next month. Example: `from=2026-01-01`, `to=2026-02-01` with `resolution=day` covers January and spans 31 days.
- **Range rule**: Where a tool takes a start and an end (`startDate`/`endDate`, `from`/`to`, `createdFrom`/`createdTo`, `lastChangedFrom`/`lastChangedTo`, `startedFrom`/`startedTo`), the start must not be after the end. Otherwise the tool returns `Invalid range: <start> must not be after <end>.` For optional ranges, the check applies only when both values are set.
- **Span limits**: Tools with a resolution also limit the length of the range. See [Span limits](#span-limits).
- **ID characters**: `systemKey`, `deviceId` and the entries of `deviceIds` and of `systemKey` filters (1-100 characters) may contain only letters, digits, `.`, `_` and `-`. The values `.` and `..` are rejected.
- **Abbreviations**: The entries of `measurementType` and `abbreviations` (1-50 characters) follow the same ID rule. A comma, a slash or `..` is rejected, because the value becomes part of the request path.
- **Numeric IDs**: `ticketId` (`get_ticket`, `update_ticket`, `investigate_ticket`), the entries of `ticketIds` (`get_alarms`) and `alarmId` (`get_alarm`) have 1-20 characters and must contain digits only. Otherwise: `ticketId must contain digits only.` (or `ticketIds`, `alarmId`).
- **Device types**: `deviceType` is one of `inverters`, `sensors`, `meters`, `statuses`, `stringboxes`, `trackers`, `batteries` or `power-plant-controllers`.
- **Output cap**: Tool results and resource contents are capped at 200,000 characters. A longer result is cut at that length and ends with this note: `[Truncated: response exceeded 200000 characters. Narrow the date range or request fewer measurement types.]` The truncated JSON is no longer valid JSON. Narrow the range and call the tool again.
- **Response size limit**: A response from the VCOM API larger than 20,000,000 bytes is rejected and is not retried. The tool returns `Error in <tool>: Response exceeded the size limit. Please narrow the date range or request fewer measurement types.`
- **Resource MIME type**: Resources are served as `application/json`. If the output cap truncates a resource, it is served as `text/plain`.

## Span limits

The maximum time between `from` and `to` depends on the resolution. These limits come from the VCOM API. The server checks them before the request and returns `Invalid range: the maximum span for resolution "<resolution>" is <limit>. Split the range or use a coarser resolution.` A range exactly as long as the limit is accepted.

| Resolution | Maximum span |
|------------|--------------|
| `minute` (device and bulk tools) | 1 day |
| `interval`, `fifteen-minutes`, `thirty-minutes`, `hour` | 31 days |
| `day` | 60 days |
| `month` | 1 year (366 days) |
| `year` | no limit |

Resolutions each tool offers:

| Tool | Resolutions (default first) |
|------|-----------------------------|
| `get_measurements` (`source` `basics`) | `interval`, `fifteen-minutes`, `thirty-minutes`, `hour`, `day`, `month`, `year` |
| `get_measurements` (`source` `calculations`) | `day`, `month`, `year` |
| `get_satellite_irradiance` | `hour`, `interval`, `day`, `month`, `year` |
| `get_device_measurements` | `interval`, `minute`, `fifteen-minutes`, `thirty-minutes`, `hour`, `day`, `month`, `year` |
| `get_simulation` | `interval`, `day`, `month`, `year` |
| `get_inverter_pr` | `day` (60 days), `month` (1 year) |
| `get_portfolio_measurements` | `day`, `month`, `year` |
| `get_environmental_savings` | `day`, `month`, `year` (no span check) |

The `minute` resolution works only on blue'Log XM/XC with firmware 2.0 or higher. System and device bulk requests still have a maximum span of 24 hours for every resolution.

Other limits:

| Tool | Limit |
|------|-------|
| `get_bulk_measurements` | At most 24 hours between `from` and `to`, for every resolution. A coarser resolution does not lift the limit, so the error says `Split the range.` |
| `get_device_bulk_measurements` | At most 24 hours. Error: `Invalid range: the maximum span for bulk requests is 24 hours. Split the range.` |
| `get_device_measurements` and `get_device_bulk_measurements` with `deviceType` `statuses` | At most 24 hours and no `resolution`. Errors: `Invalid range: the maximum span for status devices is 24 hours. Split the range.` and `Status devices do not support a resolution. Omit resolution.` |
| `get_forecast` (with `from` and `to`) | At most 1 month between `from` and `to` (checked as 31 days). `to` at most 96 hours after the current time. |
| `get_yield_projection` | No span check. The resolution is fixed to month, so use whole months. |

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

## Devices

Device tools work on one device type per call: `inverters`, `sensors`, `meters`, `statuses`, `stringboxes`, `trackers`, `batteries` or `power-plant-controllers`. The device IDs from `get_devices` are the inputs of the other device tools, and `get_device_abbreviations` lists the valid abbreviations for a device. The tools check credentials, range and span before any request.

### `get_devices`

List the devices of one type in a system, or return the details of one device.

- **Arguments**:
  - `systemKey` (string, required): from `get_systems`.
  - `deviceType` (string, required): see above.
  - `deviceId` (string, optional, 1-100 characters, ID rule): a device ID from the list. Omit it to list all devices of the type.
- **Endpoint**: `GET /systems/{systemKey}/{deviceType}` or `GET /systems/{systemKey}/{deviceType}/{deviceId}`
- **Cache**: 1 hour.

### `get_device_abbreviations`

List the measurement abbreviation IDs one device provides.

- **Arguments**: `systemKey` (string, required), `deviceType` (string, required), `deviceId` (string, required, from `get_devices`).
- **Endpoint**: `GET /systems/{systemKey}/{deviceType}/{deviceId}/abbreviations`
- **Cache**: 24 hours.

### `get_device_measurements`

Get measurements of selected devices and abbreviations for a time range.

- **Arguments**:
  - `systemKey`, `deviceType` (required).
  - `deviceIds` (string[], required, 1-10 items, ID rule): from `get_devices`.
  - `abbreviations` (string[], required, 1-5 items, ID rule): from `get_device_abbreviations`.
  - `from`, `to` (string, required): start and end date or datetime.
  - `resolution` (string, optional): `minute`, `interval`, `fifteen-minutes`, `thirty-minutes`, `hour`, `day`, `month` or `year`. Default `interval`. `minute` works only on blue'Log XM/XC with firmware 2.0 or higher. Not allowed for `statuses`.
- **Limits**: See [Span limits](#span-limits). `statuses` allow 24 hours and no `resolution`.
- **Endpoint**: `GET /systems/{systemKey}/{deviceType}/{deviceIds}/abbreviations/{abbreviations}/measurements`
- **Notes**: One API call per tool call. The response is the VCOM JSON.

### `get_device_bulk_measurements`

Get measurements of many devices of one type in one call, grouped by timestamp.

- **Arguments**:
  - `systemKey`, `deviceType` (required).
  - `from`, `to` (string, required): `to` at most 24 hours after `from`.
  - `resolution` (string, optional): `minute`, `interval`, `fifteen-minutes`, `thirty-minutes`, `hour` or `day`. Default `interval`. Not allowed for `statuses`.
  - `deviceIds` (string[], optional, 1-50 items): return only these devices. Omit for all.
  - `abbreviations` (string[], optional, 1-20 items): return only these abbreviations. Omit for all.
- **Limits**: At most 24 hours for every resolution. A coarser resolution does not lift the limit; split the range.
- **Endpoint**: `GET /systems/{systemKey}/{deviceType}/bulk/measurements`

## Measurements

### `get_abbreviations`

List the measurement abbreviations (types) that exist for one system. Use them as `measurementType` in `get_measurements` (with the same `source`) and as `abbreviations` in `get_bulk_measurements`.

- **Arguments**:
  - `systemKey` (string, required).
  - `source` (string, optional): `basics` (default, measured values) or `calculations` (VCOM-calculated values such as `PR` performance ratio, `VFG` availability and `E_N` normalized production).
- **Endpoint**: `GET /systems/{systemKey}/basics/abbreviations` or `GET /systems/{systemKey}/calculations/abbreviations`
- **Cache**: 24 hours.

### `get_measurements`

Get measurements of one system for a time range.

- **Arguments**:
  - `systemKey` (string, required).
  - `startDate` (string, required): start date or datetime.
  - `endDate` (string, required): end date or datetime.
  - `measurementType` (string[], required, 1-20 items of 1-50 characters, ID rule): measurement abbreviations, for example `["E_Z_EVU"]`. Use `get_abbreviations` to list them. Duplicates are removed.
  - `resolution` (string, optional): `interval`, `fifteen-minutes`, `thirty-minutes`, `hour`, `day`, `month` or `year`. Default `interval`, or `day` with `source` `calculations`. See [Span limits](#span-limits).
  - `source` (string, optional): `basics` (default, measured values) or `calculations` (`PR`, `VFG`, `E_N`). Calculations support only `day`, `month` and `year`. Otherwise: `Calculations support the resolutions day, month and year. Omit resolution for day, or set source to "basics" for finer resolutions.`
- **Returns**: `{ "measurements": [{ "timestamp", "type", "value", "systemKey" }] }`. `value` is a number, or `null` when VCOM reports a missing or non-numeric value. A type without data in the response produces no entries.
- **Endpoint**: `GET /systems/{systemKey}/{source}/abbreviations/{abbreviations}/measurements`, with `basics` or `calculations` as `{source}`.
- **API calls**: One call per 5 types, because the endpoint accepts at most 5 abbreviations. 12 types need 3 calls. The calls run one after another through the shared throttle, in the order of the types. At the first failing call the tool returns an error, sends no further call and returns no partial result.

### `get_bulk_measurements`

Get bulk measurements of one system for a range of at most 24 hours, optionally filtered by abbreviations and devices.

- **Arguments**:
  - `systemKey` (string, required).
  - `from` (string, required): start date or datetime.
  - `to` (string, required): end date or datetime, at most 24 hours after `from`.
  - `resolution` (string, optional): `interval`, `minute`, `fifteen-minutes`, `thirty-minutes`, `hour` or `day`. Default `interval`.
  - `abbreviations` (string[], optional, 1-20 items of 1-50 characters, ID rule): return only these abbreviations.
  - `deviceIds` (string[], optional, 1-50 items): return only these devices.
- **Endpoint**: `GET /systems/{systemKey}/bulk/measurements`
- **Notes**: The response is JSON; CSV is not offered. `minute` works only on blue'Log XM/XC with firmware 2.0 or higher. For single devices use `get_device_bulk_measurements`.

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
  - With `from` and `to`, the range is at most 1 month, and `to` is at most 96 hours after the current time. Errors: `Invalid range: the maximum span for forecasts is 1 month. Split the range.` and `Forecasts are limited to 96 hours into the future. Use get_current_time to choose a valid end time.`
- **Endpoint**: `GET /systems/{systemKey}/forecasts/forecast`
- **Notes**: The deprecated VCOM parameter `hours_into_future` is not offered. The response is JSON. The time zone is the VCOM default (the system time zone). For the long-term monthly yield use `get_yield_projection`.

## Analytics

### `get_simulation`

Get the simulated yield (expected, min and max per timestamp) of a system, for comparison with measured production.

- **Arguments**:
  - `systemKey` (string, required).
  - `from`, `to` (string, required): start and end date or datetime.
  - `resolution` (string, optional): `interval`, `day`, `month` or `year`. Default `interval`. Systems without a sensor only support `day` or coarser.
  - `considerPowerControl` (boolean, optional): whether power control curtailment is considered. Default true.
- **Limits**: See [Span limits](#span-limits).
- **Endpoint**: `GET /systems/{systemKey}/calculations/simulation`

### `get_inverter_pr`

Get the performance ratio (PR) per inverter and timestamp.

- **Arguments**:
  - `systemKey` (string, required).
  - `from`, `to` (string, required): dates in `YYYY-MM-DD` format, no time part.
  - `deviceIds` (string[], required, 1-10 items): inverter IDs from `get_devices` with `deviceType` `inverters`.
  - `resolution` (string, optional): `day` or `month`. Default `day`.
- **Limits**: 60 days for `day`, 1 year for `month`. The `month` error says `Split the range.` because no coarser resolution exists.
- **Endpoint**: `GET /systems/{systemKey}/inverters/pr`

### `get_kpi_targets`

Get the 12 monthly target values (January to December) for the performance ratio or the availability of a system.

- **Arguments**: `systemKey` (string, required), `kind` (string, required): `pr` or `availability`.
- **Notes**: PR targets pair with the calculations ID `PR`, availability targets with `VFG`. Read the actual values with `get_measurements` and `source` `calculations`.
- **Endpoint**: `GET /systems/{systemKey}/kpi-targets/{kind}`
- **Cache**: 1 hour.

### `get_environmental_savings`

Get the CO2 savings (kg) or the tree equivalents of a system per timestamp. Values may be `null`.

- **Arguments**:
  - `systemKey` (string, required).
  - `kind` (string, required): `co2` or `tree`.
  - `from`, `to` (string, optional): start and end date or datetime. Give both or neither. Otherwise: `Provide both from and to, or neither.`
  - `resolution` (string, optional): `day`, `month` or `year`. Default `day`. Needs `from` and `to`. Otherwise: `resolution requires from and to. Provide both or omit resolution.`
- **Notes**: Without `from` and `to`, VCOM returns one aggregated lifetime value. No span check applies.
- **Endpoint**: `GET /systems/{systemKey}/environmental-savings/{kind}`

### `get_yield_projection`

Get the long-term projected specific energy yield per month of a system. It is not the short-term power forecast of `get_forecast`.

- **Arguments**:
  - `systemKey` (string, required).
  - `kind` (string, required): `forecast` for the standard yield projection, `alternative` for the alternative yield.
  - `from`, `to` (string, required): start and end date or datetime. Use whole months, because the resolution is fixed to month.
- **Endpoint**: `GET /systems/{systemKey}/forecasts/yield/specific-energy` (`forecast`) or `GET /systems/{systemKey}/forecasts/alternative-yield/specific-energy` (`alternative`)

## Portfolio

Portfolio tools work across all systems the VCOM user can access. Use them for rankings and comparisons instead of calling `get_measurements` once per system.

### `get_portfolio_abbreviations`

List the system-level measurement abbreviation IDs available across the portfolio.

- **Arguments**: none.
- **Endpoint**: `GET /systems/abbreviations`
- **Cache**: 24 hours.

### `get_portfolio_measurements`

Get measurements of the selected abbreviations for every system the user can access, grouped by `systemKey`.

- **Arguments**:
  - `abbreviations` (string[], required, 1-5 items, ID rule): from `get_portfolio_abbreviations`.
  - `from`, `to` (string, required): start and end date or datetime.
  - `resolution` (string, optional): `day`, `month` or `year`. Default `day`.
- **Limits**: 60 days for `day`, 1 year for `month`, no limit for `year`.
- **Notes**: Values may be strings, for example `"52.182"`.
- **Endpoint**: `GET /systems/abbreviations/{abbreviations}/measurements`

## Alarms

Alarm texts (component names, closing comments) come from VCOM and are passed on unchanged. See [SECURITY.md](../SECURITY.md).

### `get_alarms`

List VCOM alarms with type, component, severity, start, duration, affected power and losses. Open alarms are returned by default.

- **Arguments**: all optional. Arrays match any of the given values. The server joins array values with commas.
  - `systemKey` (string[], 1-20 items): system keys from `get_systems`.
  - `status` (string[]): `open` or `closed`. Defaults to open; pass both to include closed alarms.
  - `severity` (string[]): `normal`, `high` or `critical`.
  - `alarmType` (string[], 1-20 items of 1-50 characters): for example `total-outage` or `misproduction`.
  - `componentType` (string[], 1-20 items of 1-50 characters): for example `system` or `inverter`.
  - `ticketIds` (string[], 1-20 items, digits only): ticket IDs from `get_tickets`.
  - `createdFrom`, `createdTo`, `lastChangedFrom`, `lastChangedTo`, `startedFrom`, `startedTo` (string, datetime): ranges for `createdAt`, `lastChangedAt` and `startedAt`. A date-only value is rejected.
- **Limits**: VCOM returns at most the 1000 most recently updated alarms. Narrow with `systemKey`, `status`, `severity` or time filters.
- **Endpoint**: `GET /alarms`

### `get_alarm`

Get one alarm with component, severity, status, duration, losses and closing details.

- **Arguments**: `alarmId` (string, required, digits only, 1-20 characters): from `get_alarms`.
- **Endpoint**: `GET /alarms/{alarmId}`

## Tickets

### `get_tickets`

List VCOM tickets. All arguments are optional. Arrays match any of the given values. The server joins array values with commas.

- **Arguments**:
  - `systemKey` (string): only tickets of this system.
  - `status` (string[], 1-20 items, each 1-50 characters, no commas or control characters): for example `open`, `closed`, `deleted`, `assigned`, `inProgress`. Custom statuses are accepted.
  - `priority` (string[], 1-4 unique values): `low`, `normal`, `high` or `urgent`.
  - `severity` (string[], 1-3 unique values): `normal`, `high` or `critical`.
  - `assignee` (string, 1-100 characters): username of the assignee.
  - `createdFrom`, `createdTo` (string, datetime): range for `createdAt`. A date-only value is rejected.
  - `lastChangedFrom`, `lastChangedTo` (string, datetime): range for `lastChangedAt`. A date-only value is rejected.
- **Returns**: The VCOM ticket objects with the fields `id`, `systemKey`, `designation`, `description`, `summary`, `createdAt`, `lastChangedAt`, `rectifiedAt`, `status`, `priority`, `fieldService` and `severity`. Use `get_ticket` for assignee, cause, comments and outage.
- **Endpoint**: `GET /tickets`

### `get_ticket`

Get one ticket and, on request, its comments, history, outage and yield-loss calculation.

- **Arguments**:
  - `ticketId` (string, required, digits only, 1-20 characters): from `get_tickets` or from `get_alarms` (`ticketId`).
  - `include` (string[], optional): any of `comments`, `history`, `outage` and `yieldLosses`. Duplicates are removed. Each part costs one extra API call.
- **Returns**: `{ "ticket": ... }` plus one key per requested part. A part that does not exist for the ticket (HTTP 404) is `null`. Other errors fail the whole call.
- **Endpoints**: `GET /tickets/{ticketId}`, and for the parts `/comments`, `/histories`, `/outage` and `/yield-losses` below it. The parts run one after another.
- **Notes**: Ticket texts and comments come from VCOM and are passed on unchanged. See [SECURITY.md](../SECURITY.md).

### `get_ticket_causes`

List the ticket causes known to VCOM as strings. Use these values for the `cause` field of `create_ticket` and `update_ticket`.

- **Arguments**: none.
- **Endpoint**: `GET /tickets/causes`
- **Cache**: 24 hours.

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
  - `cause` (string, optional, 1-255 characters): must be a cause known to VCOM. Use `get_ticket_causes`.
  - `includeInReports` (string, optional): `no`, `detail` or `summary`.
  - `fieldService` (boolean, optional): whether a field service visit is needed.
- **Returns**: The VCOM response, which contains the new `ticketId`.
- **Endpoint**: `POST /tickets`

### `update_ticket`

Update fields of an existing ticket. **Opt-in write tool.** Only the fields you give are changed. The annotations mark it as destructive (it overwrites fields) and idempotent. Like `create_ticket`, it is retried only on HTTP 429, never on network errors or 5xx responses.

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

## Prompts and server instructions

### Server instructions

The server sends usage instructions to the client when it connects. Clients usually add them to the context of the model. They summarize:

- Where IDs come from: `get_systems` for `systemKey`; `get_abbreviations`, `get_device_abbreviations` and `get_portfolio_abbreviations` for measurement IDs; `get_devices` for device IDs.
- Call `get_current_time` before turning relative dates into `from` and `to`.
- Compare systems with one `get_portfolio_measurements` call, not a loop over `get_measurements`.
- Span limits per resolution, including `minute` for device and bulk tools, and the 24-hour rule for bulk and status requests, which can only be split.
- PR and availability are VCOM calculations: use `source` `calculations`.
- Values may be `null`. VCOM limits requests per day, so plan few, narrow calls.
- Ticket write tools exist only when the operator enabled them.

### Prompts

A prompt returns one user message with a numbered list of tool calls. The text uses only fixed wording and the validated arguments. The model then runs the calls with the normal tools. Clients show prompts as prompt templates or slash commands, depending on the client.

| Prompt | Arguments | Steps |
|--------|-----------|-------|
| `system_health_check` | `systemKey` (string, ID rule) | `get_last_data_input`; open alarms with `get_alarms`; open tickets with `get_tickets`; `get_current_time`; previous full day's energy with `get_measurements`; `get_technical_data` for nominal power; `get_simulation` for the same day. Ends with a status (ok, warning or critical), findings and next action. |
| `monthly_performance_report` | `systemKey` (string, ID rule), `month` (`YYYY-MM`, for example `2026-03`) | Daily energy with `get_measurements`; nominal power with `get_technical_data`; `PR` and `VFG` with `source` `calculations`; `get_kpi_targets` for `pr` and `availability`; tickets created in the month with `get_tickets`. |
| `investigate_ticket` | `ticketId` (string, digits only) | `get_ticket` with all parts; `get_alarms` for the ticket; `get_devices` for inverters; `get_device_abbreviations`; `get_device_measurements` around the outage; comparison with an unaffected inverter. |

An invalid argument, for example `month` `2026-13`, is rejected by the MCP layer before the prompt text is built.

## Rate limits and retries

VCOM limits requests per minute and per day, depending on the API plan. Every response carries the headers `X-RateLimit-Remaining-Minute`, `X-RateLimit-Reset-Minute`, `X-RateLimit-Remaining-Day` and `X-RateLimit-Reset-Day`.

**Pacing.** API requests share one queue. A request starts at least `METEOCONTROL_MIN_INTERVAL_MS` (default 2000 ms) after the previous API request started. Login and token-refresh requests track OAuth rate-limit headers separately and do not use this setting. Set the value for your API plan. Recommended values:

| Plan | Calls per minute | Calls per day | `METEOCONTROL_MIN_INTERVAL_MS` |
|------|-----------------:|--------------:|-------------------------------:|
| API 500 (Basic) | 30 | 500 | 2000 |
| API 10 000 (Professional) | 90 | 10,000 | 700 |
| API 100 000 (Premium) | 270 | 100,000 | 250 |
| API 150 000 (Contact Sales) | 360 | 150,000 | 200 |

**Minute window.** API and OAuth responses track separate minute windows. When an API response reports `X-RateLimit-Remaining-Minute: 0`, no API request starts before `X-RateLimit-Reset-Minute`. Requests already queued wait too. The wait is capped at 65 seconds. OAuth token requests wait on their own response headers, but have no fixed client-side interval. A 429 uses the relevant reset only when its header is present and in the future. Otherwise the normal API retry backoff applies; OAuth requests are not retried automatically.

**Clock skew.** The wait for the minute and the day reset is measured against the `Date` header of the response: the server adds `reset - Date` to its own clock. If the response has no usable `Date` header, the server uses its own clock.

**Daily quota.** When an API 429 reports `X-RateLimit-Remaining-Day: 0`, the request fails at once and is not retried. The tool returns `Error in <tool>: Daily API quota exhausted. It resets at <time>.` The time is the value of `X-RateLimit-Reset-Day`. If the header is missing, the text is `It resets at the start of the next quota day.` OAuth daily quota is tracked separately and blocks token requests with `OAuth token quota exhausted.`

**Quota block.** After an API 429 with daily quota exhausted, or any API response with `X-RateLimit-Remaining-Day: 0`, the server blocks API requests until `X-RateLimit-Reset-Day`. If that header is missing or unreadable, it blocks for 60 seconds. The block never lasts longer than 24 hours, and a later response never shortens a running block. OAuth responses with daily quota exhausted block token requests separately. Cached calls can still work when no token request is needed.

**Retry policy.** Each request is tried up to 3 times in total.

| Method | Retried on |
|--------|------------|
| `GET` | Network errors and status 429, 500, 502, 503, 504. |
| `POST`, `PATCH` | Status 429 only. |

The wait before a retry is `1000 ms * 2^(attempt-1)` with plus or minus 25% jitter, at most 30 seconds. After a 429 with rate-limit headers, the retry waits for the minute reset instead. A response over the size limit is never retried.

**Login.** The server logs in with the OAuth client documented by meteocontrol and keeps the access token. It renews the token with the refresh token before it expires (60 seconds margin). If a request gets a 401, the server fetches a new token (with the refresh token if it has one, otherwise with the password) and repeats the request once. The original response's rate-limit headers are processed before this replay. If VCOM answers the password grant with HTTP 400 or 401, the server reports `Invalid MeteoControl username or password.` After this error, the server does not try to log in again for 60 seconds. OAuth responses track their own minute and daily limits; the client does not enforce a fixed 10-per-minute interval. The login request uses the same timeout, response-size cap and disabled redirects as API requests.

## Cancellation

When the MCP client cancels a request, the server stops local waits for authentication, throttle, minute-window reset and retry backoff without reserving ghost throttle slots. GET requests also pass the signal to native `fetch` and can be aborted in flight. POST and PATCH pass the signal only to local waits; once sent, a write can complete even if its caller has cancelled. The tool handler maps a local abort to an error result (`Error in <tool>: Request cancelled.`), but MCP cancellation does not guarantee that the client receives that result. A cancelled call is not retried. Remaining calls in a multi-request operation are not sent after cancellation.

A cache load or login is shared by all callers. If one caller cancels, that caller stops waiting and the load continues for the others.

## Cache

The server caches some GET responses in memory. A cache entry holds only the HTTP status and the response data. It is shared by all callers, and parallel identical requests share one API call. Failed requests are not cached. Expired entries are removed when a new value is stored. The cache retains at most 500 entries and 50 MB total; when full, it evicts the oldest retained entry, and single entries larger than the byte budget are not cached.

| Endpoint group | TTL |
|----------------|-----|
| Systems list | 10 minutes |
| System details | 10 minutes |
| Technical data | 1 hour |
| Measurement abbreviations (`basics` and `calculations`) | 24 hours |
| Device lists and device details | 1 hour |
| Device abbreviations | 24 hours |
| Portfolio abbreviations | 24 hours |
| Ticket causes | 24 hours |
| KPI targets | 1 hour |

Measurements (system, device, bulk, portfolio), satellite irradiance, forecasts, simulation, inverter PR, environmental savings, yield projection, alarms, tickets and ticket details, virtual meters and the last data input are not cached. Set `METEOCONTROL_CACHE=false` to turn the cache off. The cache is empty after a restart.

## Errors

A failed tool call returns an MCP result with `isError: true` and the text `Error in <tool>: <message>`. The server maps API errors to fixed texts and never passes raw API messages to the model.

| Cause | Message |
|-------|---------|
| HTTP 400 | `Bad request - please check your parameters` |
| HTTP 401 | `Authentication failed - please check your API key and credentials` |
| HTTP 403 | `Access denied - this feature may not be enabled for your API key` |
| HTTP 404 | `Resource not found - please check the IDs provided` |
| HTTP 429 | `Rate limit exceeded - please try again later` |
| HTTP 500 | `Server error - please try again later` |
| HTTP 502, 503 | `Service temporarily unavailable` |
| HTTP 504 | `Request timeout - please try again` |
| Other HTTP status | `API error (<status>)` |
| Request cancelled | `Request cancelled.` |
| Daily quota used up | `Daily API quota exhausted. It resets at <time>.` |
| Login rejected | `Invalid MeteoControl username or password.` |
| No response | `Network error: No response received from MeteoControl API.` |
| Response too large | `Response exceeded the size limit. Please narrow the date range or request fewer measurement types.` |
| Missing credentials | `Missing required environment variables: <names>.` with hints |

Validation errors (dates, enums, ID characters, ranges and spans) are returned before any API call. They tell the model how to fix the call:

| Text | Meaning |
|------|---------|
| `Invalid range: <start> must not be after <end>.` | Start after end. |
| `Invalid range: the maximum span for resolution "<resolution>" is <limit>. Split the range or use a coarser resolution.` | Range too long. For bulk and status requests and for `get_inverter_pr` with `month`, the text ends with `Split the range.` |
| `Status devices do not support a resolution. Omit resolution.` | `deviceType` `statuses` with `resolution`. |
| `Calculations support the resolutions day, month and year. ...` | `get_measurements` with `source` `calculations` and a finer resolution. |
| `Provide both from and to, or neither.` | Only one of `from` and `to` in `get_forecast` or `get_environmental_savings`. |
| `resolution requires from and to. Provide both or omit resolution.` | `get_environmental_savings` with `resolution` only. |
| `Must be a date in YYYY-MM-DD format.` | `get_inverter_pr` with a time part. |

## Configuration

All settings are environment variables.

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `METEOCONTROL_API_KEY` | Yes | - | VCOM API key. |
| `METEOCONTROL_USERNAME` | Yes | - | VCOM username. |
| `METEOCONTROL_PASSWORD` | Yes | - | VCOM password. |
| `METEOCONTROL_ENABLE_WRITE_TOOLS` | No | `false` | `true` registers `create_ticket` and `update_ticket`. Any other value keeps them off and logs a warning. |
| `METEOCONTROL_MIN_INTERVAL_MS` | No | `2000` | Minimum time between request starts in ms. Integer from 0 to 60000. An invalid value logs a warning and the default applies. |
| `METEOCONTROL_CACHE` | No | `true` | `false` turns the metadata cache off. Any other value except `true` logs a warning and keeps the cache on. |
| `METEOCONTROL_CLIENT_ID` | No | `vcom-api` | OAuth client ID. |
| `METEOCONTROL_CLIENT_SECRET` | No | public secret from the VCOM documentation | OAuth client secret. |
| `LOG_LEVEL` | No | `info` | `debug`, `info`, `warn` or `error`. An invalid value falls back to `info`. |
| `ENABLE_AUDIT_LOG` | No | `true` | `false` turns off audit log lines on stderr. Any other value except `true` logs a warning and keeps audit logging on. |

Fixed values (not configurable through environment variables): request timeout 30 seconds, 3 attempts per request, response size limit 20,000,000 bytes, output cap 200,000 characters.
