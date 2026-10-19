# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.4.0] - 2026-10-19

First public release.

### Security
- **BREAKING**: `create_ticket` and `update_ticket` are now opt-in. They are only registered when `METEOCONTROL_ENABLE_WRITE_TOOLS=true`. By default the server exposes 13 read-only tools. Set the variable in your client configuration to keep the old behavior.
- Updated `@modelcontextprotocol/sdk` to `^1.32.1` and `axios` to `^1.20.0`. `npm audit --omit=dev --audit-level=high` reports no findings.
- Removed dummy credential fallbacks. A missing credential now produces an error that names the variable.
- Tool and resource output is capped at 200,000 characters and ends with a truncation note.
- API responses larger than 20,000,000 bytes are rejected (`maxResponseBytes`). The tool error says `Response exceeded the size limit` and suggests a narrower date range. These responses are not retried.
- `systemKey`, `ticketId` and `deviceId` accept only letters, digits, `.`, `_` and `-`. `.` and `..` are rejected. This prevents path traversal in API URLs.

### Fixed
- `POST` requests are no longer retried on network errors, timeouts or 5xx responses. This prevents duplicate tickets. `POST` is retried only on 429. `GET` and `PATCH` are retried on network errors and on `retryStatusCodes`.
- One shared `HttpSession` serves all sub-clients, so there is one login and one global throttle instead of one per client. Concurrent logins are merged into one request, and the login uses the request timeout.
- `get_measurements` returns only data of the requested `systemKey`. Entries of other systems in the same API response are no longer included. Missing or non-numeric values are returned as `null` instead of `0`.
- Dates are validated as real calendar dates (`2025-02-30` is rejected) and UTC offsets are validated.
- Tools with a date range reject ranges where the start is after the end. Datetimes without an offset are treated as UTC.
- A login response without an access token now fails with a clear error instead of sending `Bearer undefined`.
- Truncated resource contents are served as `text/plain` because they are no longer valid JSON.
- README documented the audit variable as `ENABLE_AUDIT`. The correct name is `ENABLE_AUDIT_LOG`.

### Changed
- Tools are registered with `registerTool`, with titles and MCP annotations (`readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`).
- Startup configuration moved to `loadConfig` (`src/config.ts`). An invalid `LOG_LEVEL` falls back to `info`. An invalid `LOG_LEVEL` or `METEOCONTROL_ENABLE_WRITE_TOOLS` value logs one startup warning that names the variable and the fallback.
- The server version comes from one source (`src/version.ts`) and is checked against `package.json` and `server.json` in tests.
- The server closes cleanly on `SIGINT` and `SIGTERM`.
- Added `npm run smoke`, a read-only check against the live API that prints only counts.
- CI: dependency audit gate, format check, coverage thresholds (`npm run test:ci`), concurrency group and read-only permissions. The release workflow checks that the tag matches the `package.json` version. Added Dependabot for npm and GitHub Actions.
- Added `CODE_OF_CONDUCT.md`, removed the stale manual script `tests/test_connection.ts`, and pinned GitHub Actions to commit SHAs.
- Documentation updated: README, `docs/API.md` (annotations, `null` values, truncation, range rule), `docs/ARCHITECTURE.md` (`HttpSession`, retry policy), and a threat model in `SECURITY.md`.

## [1.3.0] - 2026-07-02

### Added
- MCP protocol tests for all 15 tool handlers (InMemoryTransport)
- GitHub Actions CI and release workflow (npm provenance)
- SECURITY.md, issue and PR templates
- server.json manifest for the official MCP registry, smithery.yaml
- TypeScript declaration files in the npm package
- README quickstart instructions for OpenAI Codex CLI and Google Gemini CLI

### Changed
- Prepared the first public release (npm package metadata, MCP registry manifest)
- Extracted createServer factory (src/server.ts) from entry point
- docs/API.md now documents all 15 tools and 2 resources
- Test files are excluded from the published npm package (dedicated tsconfig.build.json)

### Security
- Updated axios and @modelcontextprotocol/sdk to patch known advisories

## [1.2.0] - 2026-01-08

### Added
- **Modular Client Architecture**: Extracted domain logic into `SystemsClient`, `MeasurementsClient`, and `TicketsClient`.
- **Integrated Throttling**: Advanced "Next-Available-Slot" queuing in `BaseClient` ensuring 1 req/sec API compliance while allowing parallel requests.
- **Performance Benchmarks**: Added tests to verify and measure client performance.
- **Architectural Docs**: New `docs/ARCHITECTURE.md` explaining the internal design.
- **Contributing Guidelines**: New `CONTRIBUTING.md` for open-source contributors.
- **MIT License**: Standard open-source licensing.

### Changed
- **Performance**: Parallelized `getMeasurements` calls, resulting in ~15% speed improvement for multi-type requests.
- **Resilience**: Improved retry logic with exponential backoff and jitter.
- **Refactored VcomClient**: Converted to a facade pattern for better maintainability while preserving backward compatibility.
- **Documentation**: Comprehensive update to `README.md` including roadmap and community sections.

### Fixed
- **API Error Handling**: Improved sanitization of error messages to prevent data leakage.
- **Type Safety**: Extracted common types into `src/api/types.ts` and improved Zod validation coverage.

## [1.1.0] - 2025-12-15

### Added
- Audit logging for all tool calls.
- Support for Virtual Meters endpoints.
- Basic retry logic for transient API errors.

## [1.0.0] - 2024-11-20

### Added
- Initial release of the MeteoControl VCOM MCP Server.
- Support for core system tools (`get_systems`, `get_technical_data`).
- Support for measurements tools (`get_measurements`).
- Support for ticket management (`get_tickets`, `create_ticket`).
