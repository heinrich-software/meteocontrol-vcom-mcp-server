# MeteoControl VCOM MCP Server

A Model Context Protocol (MCP) server for the meteocontrol VCOM Cloud API. It lets an AI assistant such as Claude read your VCOM data: systems, devices, measurements, calculations such as performance ratio, forecasts, alarms, tickets and portfolio rankings. The server is read-only by default. Ticket writes are opt-in.

[![CI](https://github.com/heinrich-software/meteocontrol-vcom-mcp-server/actions/workflows/ci.yml/badge.svg)](https://github.com/heinrich-software/meteocontrol-vcom-mcp-server/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/meteocontrol-vcom-mcp-server)](https://www.npmjs.com/package/meteocontrol-vcom-mcp-server)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

> This is an independent community project. It is not affiliated with or endorsed by meteocontrol GmbH. "meteocontrol" and "VCOM" are trademarks of their owner.

New to VCOM API access, Node.js or MCP? Read the [Getting Started guide](docs/GETTING_STARTED.md).

## Quick start

You need a VCOM API key, the username and password of a VCOM user, and Node.js 22 or newer. See [Getting Started, Step 1](docs/GETTING_STARTED.md#step-1-get-vcom-api-access) for how to get them.

Add the server to the `mcpServers` object of your Claude Desktop configuration:

- macOS: `~/Library/Application Support/Claude/claude_desktop_config.json`
- Windows: `%APPDATA%\Claude\claude_desktop_config.json`

```json
{
  "mcpServers": {
    "meteocontrol": {
      "command": "npx",
      "args": ["-y", "meteocontrol-vcom-mcp-server"],
      "env": {
        "METEOCONTROL_API_KEY": "your_api_key_here",
        "METEOCONTROL_USERNAME": "your_username_here",
        "METEOCONTROL_PASSWORD": "your_password_here"
      }
    }
  }
}
```

Restart the client and ask: "List my meteocontrol systems."

Setup for other clients and custom integrations:

- [Claude Code](docs/GETTING_STARTED.md#claude-code)
- [OpenAI Codex CLI](docs/GETTING_STARTED.md#openai-codex-cli)
- [Google Gemini CLI](docs/GETTING_STARTED.md#google-gemini-cli)
- [VS Code, Cursor, Windsurf and other stdio MCP clients](docs/GETTING_STARTED.md#vs-code-cursor-windsurf-and-other-stdio-mcp-clients)
- [Programmatic integration with `@modelcontextprotocol/client`](docs/GETTING_STARTED.md#connecting-from-your-own-mcp-host-or-local-build)

## Tools

The server registers 28 read-only tools. `create_ticket` and `update_ticket` are registered only when `METEOCONTROL_ENABLE_WRITE_TOOLS=true`. Arguments, limits and error texts are in [docs/API.md](docs/API.md).

**Systems & devices**

| Tool | Description |
|------|-------------|
| `get_systems` | List the systems the VCOM user can access. Returns the `systemKey` for the other tools. |
| `get_system_details` | Get the master data of one system. |
| `get_technical_data` | Get nominal power, site area, panels, inverters and system configurations of a system. |
| `get_last_data_input` | Get the time of the last data input of a system. |
| `get_devices` | List the devices of one type (`inverters`, `sensors`, `meters`, `statuses`, `stringboxes`, `trackers`, `batteries`, `power-plant-controllers`), or get one device. |
| `get_virtual_meters` | List the virtual meters of a system. |
| `get_virtual_meter_readings` | Get the readings of one virtual meter. |

**Measurements & calculations**

| Tool | Description |
|------|-------------|
| `get_abbreviations` | List the measurement abbreviations of a system. `source` `calculations` lists calculated values such as `PR`, `VFG`, `E_N`. |
| `get_measurements` | Get measurements of one system for a time range. `source` `calculations` returns PR, availability and normalized production. |
| `get_bulk_measurements` | Get system-wide bulk measurements for a range of at most 24 hours. |
| `get_device_abbreviations` | List the abbreviations one device provides. |
| `get_device_measurements` | Get measurements of up to 10 devices and 5 abbreviations. Supports `minute` resolution. |
| `get_device_bulk_measurements` | Get measurements of many devices of one type for at most 24 hours. |
| `get_satellite_irradiance` | Get satellite-based irradiance for a system. |
| `get_forecast` | Get the short-term power forecast of a system. |

**Analytics**

| Tool | Description |
|------|-------------|
| `get_simulation` | Get the simulated yield (expected, min, max) to compare with measured production. |
| `get_inverter_pr` | Get the performance ratio per inverter. |
| `get_kpi_targets` | Get the 12 monthly PR or availability targets. |
| `get_environmental_savings` | Get CO2 savings or tree equivalents. |
| `get_yield_projection` | Get the long-term specific energy yield per month. |

**Portfolio**

| Tool | Description |
|------|-------------|
| `get_portfolio_abbreviations` | List the abbreviations available across all systems. |
| `get_portfolio_measurements` | Get measurements for every accessible system in one call, for rankings and comparisons. |

**Alarms**

| Tool | Description |
|------|-------------|
| `get_alarms` | List alarms (open by default) with filters for system, severity, type, ticket and time. |
| `get_alarm` | Get one alarm with component, losses and closing details. |

**Tickets**

| Tool | Description |
|------|-------------|
| `get_tickets` | List tickets with optional filters. Date filters are datetimes with a time part. |
| `get_ticket` | Get one ticket, optionally with comments, history, outage and yield losses. |
| `get_ticket_causes` | List the valid values for the `cause` field. |
| `create_ticket` (opt-in) | Create a VCOM ticket. |
| `update_ticket` (opt-in) | Update fields of an existing VCOM ticket. |

**Utility**

| Tool | Description |
|------|-------------|
| `get_current_time` | Return the current UTC time, so the assistant can resolve relative dates such as "last 2 days". |

The server also offers two read-only resources: `vcom://systems` and `vcom://systems/{systemKey}/technical-data`.

Some parameters are `datetime` only in the VCOM API and reject a date-only value: `from`/`to` of `get_forecast`, the date filters of `get_tickets` and `get_alarms`, `createdAt` of `create_ticket` and `rectifiedAt` of `update_ticket`. Use a value such as `2026-01-01T00:00:00Z`. After VCOM reports an exhausted daily quota, the server sends no request until the quota resets. See [docs/API.md](docs/API.md#rate-limits-and-retries). Device and portfolio tools can use many API calls, so plan with your quota in mind.

### Prompts and server instructions

The server sends usage instructions to the client when it connects. They tell the model where to find IDs, the span limits and how to read PR and availability.

It also offers three prompts. A client shows them as prompt templates or slash commands, depending on the client.

| Prompt | Arguments | Purpose |
|--------|-----------|---------|
| `system_health_check` | `systemKey` | Last data input, open alarms and tickets, previous full day's energy against the simulation. |
| `monthly_performance_report` | `systemKey`, `month` (`YYYY-MM`) | Energy, PR and availability against KPI targets, plus the tickets of the month. |
| `investigate_ticket` | `ticketId` | Ticket details, related alarms and device data around the outage. |

## Configuration

Set these variables in the `env` object of your client configuration. For local runs, the server also loads a `.env` file from the current working directory first and falls back to the package root.

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `METEOCONTROL_API_KEY` | Yes | - | VCOM API key. |
| `METEOCONTROL_USERNAME` | Yes | - | Username of a VCOM user. |
| `METEOCONTROL_PASSWORD` | Yes | - | Password of that user. |
| `METEOCONTROL_ENABLE_WRITE_TOOLS` | No | `false` | Set to the exact text `true` to register `create_ticket` and `update_ticket`. |
| `METEOCONTROL_MIN_INTERVAL_MS` | No | `2000` | Minimum time between API requests in ms, integer from 0 to 60000. Match it to your API plan. See [Getting Started](docs/GETTING_STARTED.md#api-quota-and-speed). |
| `METEOCONTROL_CACHE` | No | `true` | Set to `false` to turn off the in-memory metadata cache. |
| `METEOCONTROL_CLIENT_ID` | No | `vcom-api` | Overrides the OAuth client ID. Normally not needed. |
| `METEOCONTROL_CLIENT_SECRET` | No | public client secret | Overrides the OAuth client secret. Normally not needed. |
| `LOG_LEVEL` | No | `info` | One of `debug`, `info`, `warn`, `error`. |
| `ENABLE_AUDIT_LOG` | No | `true` | Set to `false` to turn off audit log lines on stderr. |

If a required credential is missing, the server still starts. Every data tool then returns an error that names the missing variables.

Write tools change data in VCOM. Enable them only if you accept that the assistant can create and edit tickets with your VCOM user.

## Documentation

- [Getting Started](docs/GETTING_STARTED.md): VCOM API access, client setup, example prompts, troubleshooting.
- [API reference](docs/API.md): tool arguments, limits, prompts, rate-limit behavior, error texts.
- [Architecture](docs/ARCHITECTURE.md): modules, authentication, throttle, retry policy, cancellation, cache, tests.
- [Security policy](SECURITY.md): supported versions, reporting, threat model.
- [Changelog](CHANGELOG.md)

## Development

```bash
git clone https://github.com/heinrich-software/meteocontrol-vcom-mcp-server.git
cd meteocontrol-vcom-mcp-server
npm ci
npm run build
```

Development, tests and CI run without VCOM credentials. See [CONTRIBUTING.md](CONTRIBUTING.md) for all quality gates. Only the optional live smoke check requires credentials.

| Script | Purpose |
|--------|---------|
| `npm run build` | Compile TypeScript to `dist/`. |
| `npm test` | Run all tests. |
| `npm run test:ci` | Run tests with the coverage thresholds that CI enforces. |
| `npm run test:smoke-script` | Run offline unit tests for the smoke check script. |
| `npm run typecheck` | Type-check without emitting files. |
| `npm run lint` | Run ESLint (`npm run lint:fix` fixes issues). |
| `npm run format:check` | Check formatting with Prettier (`npm run format` fixes it). |
| `npm run check` | Run typecheck, lint and tests. |
| `npm run smoke` | Run the live smoke check (see below). |

To use a local build in a client, point it at `dist/index.js` and set `cwd` to the project directory, so the server finds the `.env` file. Run `npm run build` after every source change.

```json
"meteocontrol-local": {
  "command": "node",
  "args": ["/ABSOLUTE/PATH/TO/meteocontrol-vcom-mcp-server/dist/index.js"],
  "cwd": "/ABSOLUTE/PATH/TO/meteocontrol-vcom-mcp-server"
}
```

### Smoke check (live API, read-only)

`npm run smoke` builds the project and starts `dist/index.js` over stdio. It lists the tools, calls `get_current_time` and `get_systems`, then uses discovered IDs for system details, technical data, abbreviations, simulation, KPI targets, environmental savings, alarms, tickets and inverters. It uses returned ticket, device and abbreviation IDs for detail and measurement checks when available. It also checks portfolio abbreviations and measurements, and ticket causes. Calls to optional features that return 403 or 404 are marked `skipped`; skipped calls are not verified. Unexpected errors fail the check. The number of API requests varies with discovered records and optional calls. Each tool call can use one or more VCOM requests, so the smoke check consumes daily quota. It prints tool and result counts, call status and errors, but never API data or credentials. It performs read-only calls and is not part of CI.

```bash
set -a; source .env; set +a; npm run smoke
```

The script checks `METEOCONTROL_API_KEY`, `METEOCONTROL_USERNAME` and `METEOCONTROL_PASSWORD` before it starts the server. It does not read `.env` itself; export these variables in the shell first. It exits with code 1 if a required variable is missing or if any required call or unexpected optional-call error fails.

## Contributing

Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) for the development setup, quality gates and pull request process. Participation is governed by the [Code of Conduct](CODE_OF_CONDUCT.md).

Questions, bug reports and feature requests: [GitHub issues](https://github.com/heinrich-software/meteocontrol-vcom-mcp-server/issues). Security issues: see [SECURITY.md](SECURITY.md).

## Contributors

- **[Eugen Heinrich](https://github.com/heinrich-software)** — Creator & Maintainer
- **[AlpFrost AI](https://alpfrost.ai)** — Co-development (AI agents, workflow automation & custom software)
- **[Privabo GmbH](https://privabo.com)** — Co-development (custom software & API integrations)

## License

Distributed under the MIT License. See [LICENSE](LICENSE).

The runtime dependencies use permissive licenses only: Apache-2.0 and MIT (4 packages total including transitive dependencies). Their license texts ship with the packages installed by npm.

© 2026 [heinrich-software](https://github.com/heinrich-software)
