# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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
- OAuth token refresh with the refresh token, an expiry margin of 60 seconds, a single login for concurrent requests, and a 60-second cooldown after invalid credentials (HTTP 401 or 400 `invalid_grant` on the password login).
- Rate-limit handling from the `X-RateLimit-*` headers. A used-up minute window holds back all queued requests until the reset. A 429 waits for the minute reset only when `X-RateLimit-Reset-Minute` is present and in the future, otherwise the backoff applies. Resets are measured against the `Date` header of the response. An exhausted daily quota (a 429, or any response with `X-RateLimit-Remaining-Day: 0`) fails fast with the reset time, and further requests are blocked without a request until the reset (60 seconds if the header is missing, at most 24 hours).
- Default request interval of 2000 ms, configurable from 0 to 60000 ms.
- In-memory cache for system metadata: systems and system details for 10 minutes, technical data for 1 hour, abbreviations for 24 hours. Disable it with `METEOCONTROL_CACHE=false`.
- Retry policy with exponential backoff and jitter: `GET` and `PATCH` are retried on network errors and on status 429, 500, 502, 503 and 504. `POST` is retried only on 429, so a ticket is not created twice.
- Limits: 30-second request timeout, 20,000,000 bytes per API response, 200,000 characters per tool or resource result.
