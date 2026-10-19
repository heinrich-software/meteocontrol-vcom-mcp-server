# API & Tool Reference

This document provides a detailed overview of the tools and resources exposed by the MeteoControl VCOM MCP Server.

> Tool list is verified against code by `src/server.test.ts`.

## 🛠️ MCP Tools

### Systems
Tools for exploring and retrieving information about solar PV systems.

#### `get_systems`
Retrieves a list of all systems associated with the provided API key.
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
- **Returns**: `{ measurements: [{ timestamp, type, value, systemKey }] }`. Only data of the requested `systemKey` is returned. `value` is a number or `null` when the API reports a missing or non-numeric value.
- **Performance**: Requests are automatically queued to respect the 1 req/sec limit.

#### `get_bulk_measurements`
Retrieve bulk measurements for a system and time range.
- **Arguments**:
  - `systemKey` (string, required, 1-100 chars)
  - `from` (string, required): `YYYY-MM-DD` or ISO 8601 format.
  - `to` (string, required): `YYYY-MM-DD` or ISO 8601 format.

#### `get_satellite_irradiance`
Get satellite-based irradiance data for a system. Useful for performance analysis.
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
Create a new support ticket.
- **Arguments**:
  - `systemKey` (string, required, 1-100 chars)
  - `title` (string, required, 1-255 chars)
  - `description` (string, required, 1-5000 chars)
  - `priority` (string, optional): One of `low`, `normal`, `high`, `critical`.

#### `update_ticket`
Update an existing support ticket.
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
The full list of all systems associated with the API key (JSON).

### `vcom://systems/{systemKey}/technical-data`
Direct access to the technical specification of a specific system (JSON). Useful for agents to understand system capacity and location quickly.

---

## ⚙️ Configuration Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `METEOCONTROL_API_KEY` | Env | - | Required. Your VCOM API key. |
| `METEOCONTROL_USERNAME` | Env | - | Required. Your VCOM portal username. |
| `METEOCONTROL_PASSWORD` | Env | - | Required. Your VCOM portal password. |
| `minInterval` | Number | 1000 | Minimum time between request starts (ms). |
| `timeout` | Number | 30000 | Axios request timeout (ms). |
| `maxRetries` | Number | 3 | Max attempts for transient errors. |
| `LOG_LEVEL` | Env | `info` | Logging verbosity (`debug`, `info`, `warn`, `error`). |
| `ENABLE_AUDIT_LOG` | Env | `false` | Enable detailed audit logging of all tool calls. |
