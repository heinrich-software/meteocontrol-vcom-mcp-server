# MeteoControl VCOM MCP Server

A Model Context Protocol (MCP) server for the meteocontrol VCOM Cloud API. It lets an AI assistant such as Claude read your VCOM data: systems, measurements, forecasts, satellite irradiance, tickets and virtual meters. The server is read-only by default. Ticket writes are opt-in.

[![CI](https://github.com/heinrich-software/meteocontrol-vcom-mcp-server/actions/workflows/ci.yml/badge.svg)](https://github.com/heinrich-software/meteocontrol-vcom-mcp-server/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/meteocontrol-vcom-mcp-server)](https://www.npmjs.com/package/meteocontrol-vcom-mcp-server)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

> This is an independent community project. It is not affiliated with or endorsed by meteocontrol GmbH. "meteocontrol" and "VCOM" are trademarks of their owner.

New to VCOM API access, Node.js or MCP? Read the [Getting Started guide](docs/GETTING_STARTED.md).

## Quick start

You need a VCOM API key, the username and password of a VCOM user, and Node.js 20 or newer. See [Getting Started, Step 1](docs/GETTING_STARTED.md#step-1-get-vcom-api-access) for how to get them.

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

Setup for other clients:

- [Claude Code](docs/GETTING_STARTED.md#claude-code)
- [OpenAI Codex CLI](docs/GETTING_STARTED.md#openai-codex-cli)
- [Google Gemini CLI](docs/GETTING_STARTED.md#google-gemini-cli)

## Tools

The server registers 13 read-only tools. `create_ticket` and `update_ticket` are registered only when `METEOCONTROL_ENABLE_WRITE_TOOLS=true`. Arguments, limits and error texts are in [docs/API.md](docs/API.md).

| Tool | Description |
|------|-------------|
| `get_systems` | List the systems the VCOM user can access. Returns the `systemKey` for the other tools. |
| `get_system_details` | Get detailed information for one system. |
| `get_technical_data` | Get nominal power, site area, panels, inverters and system configurations of a system. |
| `get_last_data_input` | Get the time of the last data input of a system. |
| `get_abbreviations` | List the measurement abbreviations (types) available for a system. Requires `systemKey`. |
| `get_measurements` | Get measurements of one system for a time range, with optional `resolution`. Abbreviations come from `get_abbreviations`. |
| `get_bulk_measurements` | Get bulk measurements for a range of at most 24 hours, optionally filtered by abbreviations and devices. |
| `get_satellite_irradiance` | Get satellite-based irradiance for a system. |
| `get_forecast` | Get the power forecast of a system, optionally with `from`/`to` (datetimes with a time part), `resolution` and `category`. |
| `get_tickets` | List VCOM tickets with optional filters. Date filters are datetimes with a time part. |
| `get_virtual_meters` | List the virtual meters of a system. |
| `get_virtual_meter_readings` | Get the readings of one virtual meter. |
| `get_current_time` | Return the current UTC time, so the assistant can resolve relative dates such as "last 2 days". |
| `create_ticket` (opt-in) | Create a VCOM ticket. |
| `update_ticket` (opt-in) | Update fields of an existing VCOM ticket. |

The server also offers two read-only resources: `vcom://systems` and `vcom://systems/{systemKey}/technical-data`.

Some parameters are `datetime` only in the VCOM API and reject a date-only value: `from`/`to` of `get_forecast`, the date filters of `get_tickets`, `createdAt` of `create_ticket` and `rectifiedAt` of `update_ticket`. Use a value such as `2026-01-01T00:00:00Z`. After VCOM reports an exhausted daily quota, the server sends no request until the quota resets. See [docs/API.md](docs/API.md#rate-limits-and-retries).

## Configuration

Set these variables in the `env` object of your client configuration. A `.env` file in the project directory also works for local runs.

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `METEOCONTROL_API_KEY` | Yes | - | VCOM API key. |
| `METEOCONTROL_USERNAME` | Yes | - | Username of a VCOM user. |
| `METEOCONTROL_PASSWORD` | Yes | - | Password of that user. |
| `METEOCONTROL_ENABLE_WRITE_TOOLS` | No | `false` | Set to the exact text `true` to register `create_ticket` and `update_ticket`. |
| `METEOCONTROL_MIN_INTERVAL_MS` | No | `2000` | Minimum time between API requests in ms, integer from 0 to 60000. Match it to your API plan. See [Getting Started](docs/GETTING_STARTED.md#api-quota-and-speed). |
| `METEOCONTROL_CACHE` | No | `true` | Set to `false` to turn off the in-memory cache for system metadata. |
| `METEOCONTROL_CLIENT_ID` | No | `vcom-api` | Overrides the OAuth client ID. Normally not needed. |
| `METEOCONTROL_CLIENT_SECRET` | No | public client secret | Overrides the OAuth client secret. Normally not needed. |
| `LOG_LEVEL` | No | `info` | One of `debug`, `info`, `warn`, `error`. |
| `ENABLE_AUDIT_LOG` | No | `true` | Set to `false` to turn off audit log lines on stderr. |

If a required credential is missing, the server still starts. Every data tool then returns an error that names the missing variables.

Write tools change data in VCOM. Enable them only if you accept that the assistant can create and edit tickets with your VCOM user.

## Documentation

- [Getting Started](docs/GETTING_STARTED.md): VCOM API access, client setup, example prompts, troubleshooting.
- [API reference](docs/API.md): tool arguments, limits, rate-limit behavior, error texts.
- [Architecture](docs/ARCHITECTURE.md): modules, authentication, throttle, retry policy, cache, tests.
- [Security policy](SECURITY.md): supported versions, reporting, threat model.
- [Changelog](CHANGELOG.md)

## Development

```bash
git clone https://github.com/heinrich-software/meteocontrol-vcom-mcp-server.git
cd meteocontrol-vcom-mcp-server
npm install
cp .env.example .env   # then fill in your credentials
npm run build
```

| Script | Purpose |
|--------|---------|
| `npm run build` | Compile TypeScript to `dist/`. |
| `npm test` | Run all tests. |
| `npm run test:ci` | Run tests with the coverage thresholds that CI enforces. |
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

`npm run smoke` builds the project and starts `dist/index.js` over stdio. It lists the tools and calls `get_current_time`, `get_systems` and `get_abbreviations` (for the first system). It prints only the tool count and, for each call, a status and an item count. It never prints API data. It is not part of CI.

```bash
set -a; source .env; set +a; npm run smoke
```

The script checks the environment variables before it starts the server and does not read `.env` itself. It exits with code 1 if a required variable is missing or if a call fails.

## Contributing

Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) for the development setup, quality gates and pull request process. Participation is governed by the [Code of Conduct](CODE_OF_CONDUCT.md).

Questions, bug reports and feature requests: [GitHub issues](https://github.com/heinrich-software/meteocontrol-vcom-mcp-server/issues). Security issues: see [SECURITY.md](SECURITY.md).

## License

Distributed under the MIT License. See [LICENSE](LICENSE).

© 2026 [heinrich-software](https://github.com/heinrich-software)
