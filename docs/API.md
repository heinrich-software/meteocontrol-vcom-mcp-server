# API & Tool Reference

This document provides a detailed overview of the tools and resources exposed by the MeteoControl VCOM MCP Server.

> Tool list is verified against code by `src/server.test.ts`.

By default the server registers **13 read-only tools**. `create_ticket` and `update_ticket` are registered only when `METEOCONTROL_ENABLE_WRITE_TOOLS=true` (literal string `true`). Without it, these two tools do not appear in the tool list and cannot be called.

## 🏷️ Tool Annotations

Every tool is registered with a human-readable title and MCP annotations. Clients can use them to decide when to ask for confirmation.

| Tool | Title | `readOnlyHint` | `destructiveHint` | `idempotentHint` | `openWorldHint` |
|------|-------|:---:|:---:|:---:|:---:|
| `get_systems` | List systems | true | - | - | true |
| `get_system_details` | Get system details | true | - | - | true |
| `get_technical_data` | Get technical data | true | - | - | true |
| `get_last_data_input` | Get last data input | true | - | - | true |
| `get_virtual_meters` | List virtual meters | true | - | - | true |
| `get_measurements` | Get measurements | true | - | - | true |
| `get_bulk_measurements` | Get bulk measurements | true | - | - | true |
| `get_satellite_irradiance` | Get satellite irradiance | true | - | - | true |
| `get_virtual_meter_readings` | Get virtual meter readings | true | - | - | true |
| `get_abbreviations` | List measurement abbreviations | true | - | - | true |
| `get_forecast` | Get yield forecast | true | - | - | true |
| `get_tickets` | List tickets | true | - | - | true |
| `get_current_time` | Get current UTC time | true | - | - | false |
| `create_ticket` (opt-in) | Create ticket | false | false | false | true |
| `update_ticket` (opt-in) | Update ticket | false | true | true | true |

`-` means the hint is not set. `get_current_time` is the only tool that does not call the VCOM API (`openWorldHint: false`).

## 📏 Input Rules and Output Limits

- **Dates**: `YYYY-MM-DD` or ISO 8601 (`YYYY-MM-DDTHH:mm:ss`, optional milliseconds, optional `Z` or `±HH:mm` offset). Values must be real calendar dates. `2025-02-30`, month 13, hour 24, and invalid offsets are rejected.
- **Range rule**: where a tool takes a start and an end (`startDate`/`endDate`, `from`/`to`), the start must not be after the end. Otherwise the tool returns an error: `Invalid range: <start> must not be after <end>.` Datetimes without an offset are treated as UTC for this check. For `get_virtual_meter_readings`, the check applies only when both `from` and `to` are set.
- **Output cap**: Tool results and resource contents are capped at 200,000 characters. A longer result is cut at that length and ends with this note: `[Truncated: response exceeded 200000 characters. Narrow the date range or request fewer measurement types.]` The truncated JSON is no longer valid JSON. Narrow the range and call the tool again.
- **Response size limit**: A response from the VCOM API larger than 20,000,000 bytes is rejected (client option `maxResponseBytes`) and is not retried. The tool returns an error: `Response exceeded the size limit in <tool>. Please narrow the date range or request fewer measurement types.`
- **ID characters**: `systemKey`, `ticketId` and `deviceId` (1-100 characters) may contain only letters, digits, `.`, `_` and `-`. The values `.` and `..` are rejected. Measurement type IDs are not affected.
- **Resource MIME type**: Resources are served as `application/json`. If the 200,000 character cap truncates a resource, it is served as `text/plain`.

## 🛠️ MCP Tools

### Systems
Tools for exploring and retrieving information about solar PV systems.

#### `get_systems`
Retrieves a list of all systems the configured VCOM user can access.
- **Arguments**: none.
- **Returns**: Array of system objects.

#### `get_system_details`
Get detailed information for a specific system.
- **Arguments**:
  - `systemKey` (string, required, 1-100 chars): The unique key of the system.

#### `get_technical_data`
Get technical metadata for a system (serial numbers, labels, hardware info).
- **Arguments**:
  - `systemKey` (string, required, 1-100 chars)
- **Returns**: Technical data including address, peak power, and commissioning date.

#### `get_last_data_input`
Check when the last data was received for a system.
- **Arguments**:
  - `systemKey` (string, required, 1-100 chars)

#### `get_virtual_meters`
Get virtual meters for a system.
- **Arguments**:
  - `systemKey` (string, required, 1-100 chars)

---

### Measurements
Tools for retrieving historical and real-time performance data.

#### `get_measurements`
Retrieve measurements for a specific system and time range.
- **Arguments**:
  - `systemKey` (string, required, 1-100 chars)
  - `startDate` (string, required): `YYYY-MM-DD` or ISO 8601 format.
  - `endDate` (string, required): `YYYY-MM-DD` or ISO 8601 format.
  - `measurementType` (string[], required, 1-20 items): List of measurement abbreviation IDs (e.g., `["E_Z_EVU"]`).
- **Returns**: `{ measurements: [{ timestamp, type, value, systemKey }] }`. Only data of the requested `systemKey` is returned. `value` is a number, or `null` when the API reports a missing or non-numeric value.
- **Range rule**: `startDate` must not be after `endDate`.
- **Performance**: Requests are automatically queued to respect the 1 req/sec limit.

#### `get_bulk_measurements`
Retrieve bulk measurements for a system and time range. `from` must not be after `to`.
- **Arguments**:
  - `systemKey` (string, required, 1-100 chars)
  - `from` (string, required): `YYYY-MM-DD` or ISO 8601 format.
  - `to` (string, required): `YYYY-MM-DD` or ISO 8601 format.

#### `get_satellite_irradiance`
Get satellite-based irradiance data for a system. Useful for performance analysis. `from` must not be after `to`.
- **Arguments**:
  - `systemKey` (string, required, 1-100 chars)
  - `from` (string, required): `YYYY-MM-DD` or ISO 8601 format.
  - `to` (string, required): `YYYY-MM-DD` or ISO 8601 format.
  - `resolution` (string, optional): One of `15min`, `hour`, `day`, `month`, `year`.

#### `get_virtual_meter_readings`
Get readings for a specific virtual meter.
- **Arguments**:
  - `systemKey` (string, required, 1-100 chars)
  - `deviceId` (string, required, 1-100 chars): The ID of the virtual meter.
  - `from` (string, optional): `YYYY-MM-DD` or ISO 8601 format.
  - `to` (string, optional): `YYYY-MM-DD` or ISO 8601 format.
  - `type` (string, optional): One of `all`, `auto`, `manual`.

#### `get_abbreviations`
List available measurement abbreviations/types.
- **Arguments**: none.

---

### Forecasts

#### `get_forecast`
Get yield forecast for a system.
- **Arguments**:
  - `systemKey` (string, required, 1-100 chars)
  - `hoursIntoFuture` (number, optional, integer, 0-168): Hours into the future to forecast.

---

### Tickets
Tools for maintenance and ticketing management.

#### `get_tickets`
List support tickets for a specific system or general.
- **Arguments**:
  - `systemKey` (string, optional, 1-100 chars)
  - `status` (string, optional, max 50 chars): e.g., `open`, `closed`.
  - `limit` (number, optional, integer, 1-1000): Max number of items to return.

#### `create_ticket`
Create a new support ticket. **Opt-in write tool**: registered only when `METEOCONTROL_ENABLE_WRITE_TOOLS=true`. Not idempotent. The request is never retried after a timeout or 5xx response (only after 429), so a ticket is not created twice.
- **Arguments**:
  - `systemKey` (string, required, 1-100 chars)
  - `title` (string, required, 1-255 chars)
  - `description` (string, required, 1-5000 chars)
  - `priority` (string, optional): One of `low`, `normal`, `high`, `critical`.

#### `update_ticket`
Update an existing support ticket. **Opt-in write tool**: registered only when `METEOCONTROL_ENABLE_WRITE_TOOLS=true`. Annotated as destructive (it overwrites fields) and idempotent.
- **Arguments**:
  - `ticketId` (string, required, 1-100 chars): The ID of the ticket to update.
  - `status` (string, optional, max 50 chars)
  - `title` (string, optional, 1-255 chars)
  - `description` (string, optional, 1-5000 chars)

---

### Utility

#### `get_current_time`
Returns the current UTC time. Use this to calculate start and end dates when the user asks for relative time ranges (e.g., "last 2 days").
- **Arguments**: none.

---

## 📂 MCP Resources

### `vcom://systems`
The full list of all systems the configured VCOM user can access (JSON).

### `vcom://systems/{systemKey}/technical-data`
Direct access to the technical specification of a specific system (JSON). Useful for agents to understand system capacity and location quickly. `systemKey` must be 1-100 characters.

Resource contents use the same 200,000 character cap and truncation note as tool results.

---

## ⚙️ Configuration Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `METEOCONTROL_API_KEY` | Env | - | Required. Your VCOM API key. |
| `METEOCONTROL_USERNAME` | Env | - | Required. Your VCOM portal username. |
| `METEOCONTROL_PASSWORD` | Env | - | Required. Your VCOM portal password. |
| `METEOCONTROL_ENABLE_WRITE_TOOLS` | Env | `false` | Set to `true` to register `create_ticket` and `update_ticket`. Any other value keeps them off. |
| `LOG_LEVEL` | Env | `info` | Logging verbosity (`debug`, `info`, `warn`, `error`). Invalid values fall back to `info`. |
| `ENABLE_AUDIT_LOG` | Env | `true` | Audit logging of all tool and resource calls. Set to `false` to disable. |

Client options of `VcomClient` (programmatic use, not environment variables):

| Option | Default | Description |
|--------|---------|-------------|
| `minInterval` | 2000 | Minimum time between request starts (ms). |
| `timeout` | 30000 | Request timeout (ms). Also applies to the login request. |
| `maxRetries` | 3 | Max attempts per request, including the first one. |
| `retryBaseDelay` | 1000 | Base delay for exponential backoff (ms). |
| `retryStatusCodes` | `[429, 500, 502, 503, 504]` | Status codes retried for `GET` and `PATCH`. `POST` is retried on 429 regardless of this list, because a 429 means the request was not processed. |
| `maxResponseBytes` | 20000000 | Maximum response size (bytes). |
