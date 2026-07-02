# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.3.0] - 2026-07-02

### Added
- MCP protocol tests for all 15 tool handlers (InMemoryTransport)
- GitHub Actions CI and release workflow (npm provenance)
- SECURITY.md, issue and PR templates
- server.json manifest for the official MCP registry, smithery.yaml
- TypeScript declaration files in the npm package
- README quickstart instructions for OpenAI Codex CLI and Google Gemini CLI

### Changed
- First public release on npm and GitHub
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
