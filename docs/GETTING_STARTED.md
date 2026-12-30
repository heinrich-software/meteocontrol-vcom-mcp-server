# Getting Started

This guide shows how to connect an AI assistant to your meteocontrol VCOM data with `meteocontrol-vcom-mcp-server`. It is written for solar and PV professionals. You do not need to be a developer.

> This is an independent community project. It is not affiliated with or endorsed by meteocontrol GmbH.

## What you need

| Item | Notes |
|------|-------|
| VCOM partner account | You must be an existing VCOM partner. |
| VCOM API key | Created in VCOM. See [Step 1](#step-1-get-vcom-api-access). |
| VCOM user account | Username and password of an existing VCOM user. |
| Node.js 22 or newer | See [Step 2](#step-2-install-nodejs). |
| An MCP client | Claude Desktop, Claude Code, OpenAI Codex CLI, Google Gemini CLI, VS Code, Cursor, Windsurf, or any stdio MCP host. |

The server reads data from the VCOM Cloud API: systems, devices, measurements, performance ratio, forecasts, alarms, tickets and portfolio rankings. By default it is read-only. Ticket writes (`create_ticket`, `update_ticket`) are off until you turn them on. See [Write tools](#write-tools-optional).

## Step 1: Get VCOM API access

> Already have a VCOM API key and a VCOM user account? Skip to [Step 2](#step-2-install-nodejs).

### Prerequisites

- You must be an existing VCOM partner.
- You need the "User group administrator" role to create an API key.

### Create the API key

Create the key in VCOM at portfolio level (not inside an individual system).

1. In VCOM at the portfolio level (Home icon), open **Portfolio settings** (gear icon) > **Administration** > **VCOM API**.
2. Enter a description.
3. Select an API plan.
4. Select "Create paid API key".

If you do not see the **VCOM API** entry, check that you are at the portfolio level and signed in with a VCOM partner account that has the **User group administrator** role.

The key is charged to your account. A key applies to all systems in the portfolio.

Each service level includes one API key. Additional keys are billed with the quarterly VCOM statement. To upgrade an existing key, contact sales@meteocontrol.com.

### API plans

| Plan | Calls per minute | Calls per day |
|------|-----------------:|--------------:|
| API 500 (Basic) | 30 | 500 |
| API 10 000 (Professional) | 90 | 10,000 |
| API 100 000 (Premium) | 270 | 100,000 |
| API 150 000 (Contact Sales) | 360 | 150,000 |

These limits are as published by meteocontrol at the time of writing. They may change. Check the current values in VCOM.

### Credentials

The API needs two things:

- the API key, and
- the username and password of an existing VCOM user.

The API returns only data of systems that this user may access in VCOM.

meteocontrol recommends a separate, dedicated VCOM user for API access. This improves security and traceability. You can block a single user from the API only by deleting that user. If a key is compromised, invalidate it in VCOM and create a new one.

### Support and documentation

- meteocontrol does not provide support for writing API queries or third-party tools.
- Questions about this server: use the [GitHub issues](https://github.com/heinrich-software/meteocontrol-vcom-mcp-server/issues).
- Official API documentation: <https://meteocontrol.github.io/vcom-api/>. In VCOM, open "Help" > "Developer space".

Sources: [VCOM API (help center)](https://help-center.meteocontrol.com/en/vcom-cloud/latest/vcom-api), [VCOM API interface (FAQ)](https://zammad.meteocontrol.de/help/en-us/30-faqs/106-vcom-vcom-api-interface).

## Step 2: Install Node.js

> Only needed if Node.js 22 or newer is not installed yet.

First check whether a compatible version is already installed:

1. Open a terminal window (Terminal on macOS, Command Prompt or PowerShell on Windows).
2. Run `node --version`.
3. If the output starts with `v22` or a higher number, skip the rest of this step and continue with [Step 3](#step-3-add-the-server-to-your-mcp-client).

If `node` is not found or the version is older than `v22`:

1. Download the LTS version of Node.js (22 or newer) from <https://nodejs.org>.
2. Run the installer.
3. Open a new terminal window and run `node --version` again to confirm it starts with `v22` or higher.

`npx` is included with Node.js. You do not need to install it separately.

## Step 3: Add the server to your MCP client

The steps below use Claude Desktop. For other clients, see [Other MCP clients](#other-mcp-clients).

1. Open the Claude Desktop configuration file (create it if it does not exist yet):
   - macOS: `~/Library/Application Support/Claude/claude_desktop_config.json`
   - Windows: `%APPDATA%\Claude\claude_desktop_config.json`
2. Add the `"meteocontrol"` entry to the `mcpServers` object (keep any other servers you already have) and replace the three placeholder values.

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

3. Save the file.
4. Restart the client.

Notes:

- `METEOCONTROL_API_KEY`, `METEOCONTROL_USERNAME` and `METEOCONTROL_PASSWORD` are required.
- Keep values in quotes. This matters if a value contains special characters such as `#`.
- The configuration file stores the password in plain text. Protect the file (see [Security checklist](#security-checklist)).
- Restart the client after every change to the configuration.

### Other MCP clients

#### Claude Code

```bash
claude mcp add meteocontrol \
  --env METEOCONTROL_API_KEY=your_api_key_here \
  --env METEOCONTROL_USERNAME=your_username_here \
  --env METEOCONTROL_PASSWORD=your_password_here \
  -- npx -y meteocontrol-vcom-mcp-server
```

#### OpenAI Codex CLI

Add the server with the CLI:

```bash
codex mcp add meteocontrol \
  --env METEOCONTROL_API_KEY=your_api_key_here \
  --env METEOCONTROL_USERNAME=your_username_here \
  --env METEOCONTROL_PASSWORD=your_password_here \
  -- npx -y meteocontrol-vcom-mcp-server
```

Or edit `~/.codex/config.toml`:

```toml
[mcp_servers.meteocontrol]
command = "npx"
args = ["-y", "meteocontrol-vcom-mcp-server"]

[mcp_servers.meteocontrol.env]
METEOCONTROL_API_KEY = "your_api_key_here"
METEOCONTROL_USERNAME = "your_username_here"
METEOCONTROL_PASSWORD = "your_password_here"
```

ChatGPT's built-in connectors support hosted (remote) MCP servers, not local stdio processes. For a local server like this one, use Codex CLI.

#### Google Gemini CLI

Add the server with the CLI:

```bash
gemini mcp add meteocontrol npx -y meteocontrol-vcom-mcp-server \
  --env METEOCONTROL_API_KEY=your_api_key_here \
  --env METEOCONTROL_USERNAME=your_username_here \
  --env METEOCONTROL_PASSWORD=your_password_here
```

Or edit `~/.gemini/settings.json`. The format is the same as for Claude Desktop.

The flags of `codex mcp add` and `gemini mcp add` can change between CLI versions. Run the command with `--help` if it does not match your version. The configuration file approach does not depend on the flags.

#### VS Code, Cursor, Windsurf and other stdio MCP clients

Any MCP client that supports local `stdio` servers can run `meteocontrol-vcom-mcp-server` with the same command, arguments and environment variables:

- **Command**: `npx`
- **Args**: `["-y", "meteocontrol-vcom-mcp-server"]`
- **Env**: `METEOCONTROL_API_KEY`, `METEOCONTROL_USERNAME`, `METEOCONTROL_PASSWORD`

Example for VS Code (`.vscode/mcp.json`):

```json
{
  "servers": {
    "meteocontrol": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "meteocontrol-vcom-mcp-server"],
      "env": {
        "METEOCONTROL_API_KEY": "${input:vcom_api_key}",
        "METEOCONTROL_USERNAME": "${input:vcom_username}",
        "METEOCONTROL_PASSWORD": "${input:vcom_password}"
      }
    }
  }
}
```

Cursor (`~/.cursor/mcp.json`) and Windsurf use the same `mcpServers` JSON structure as Claude Desktop above.

#### Connecting from your own MCP host or local build

To connect programmatically using the official `@modelcontextprotocol/client` over `stdio`:

```ts
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

const transport = new StdioClientTransport({
  command: "npx",
  args: ["-y", "meteocontrol-vcom-mcp-server"],
  env: {
    ...process.env,
    METEOCONTROL_API_KEY: process.env.METEOCONTROL_API_KEY!,
    METEOCONTROL_USERNAME: process.env.METEOCONTROL_USERNAME!,
    METEOCONTROL_PASSWORD: process.env.METEOCONTROL_PASSWORD!
  }
});

const client = new Client({ name: "my-vcom-app", version: "1.0.0" });
await client.connect(transport);
const systems = await client.callTool({ name: "get_systems", arguments: {} });
```

If you cloned the repository and built it locally (`npm ci && npm run build`), replace `"npx"` / `["-y", "meteocontrol-vcom-mcp-server"]` with `"node"` / `["/ABSOLUTE/PATH/TO/meteocontrol-vcom-mcp-server/dist/index.js"]`. You can then store the credentials in a local `.env` file (the server checks the current working directory first and falls back to the package root).

### Optional variables

Add optional variables to the same `env` object.

| Variable | Default | Effect |
|----------|---------|--------|
| `METEOCONTROL_ENABLE_WRITE_TOOLS` | `false` | Set to the exact text `true` to register `create_ticket` and `update_ticket`. Any other value keeps them off. |
| `METEOCONTROL_MIN_INTERVAL_MS` | `2000` | Minimum time between API requests in ms (0 to 60000). Set it for your API plan. See [API quota and speed](#api-quota-and-speed). |
| `METEOCONTROL_CACHE` | `true` | Set to `false` to turn off the in-memory metadata cache. |
| `METEOCONTROL_CLIENT_ID`, `METEOCONTROL_CLIENT_SECRET` | public meteocontrol client | Override the OAuth client. You normally do not need them. |
| `LOG_LEVEL` | `info` | One of `debug`, `info`, `warn`, `error`. An invalid value falls back to `info`. |
| `ENABLE_AUDIT_LOG` | `true` | Set to `false` to turn off audit log lines. |

An invalid value for `LOG_LEVEL`, `ENABLE_AUDIT_LOG`, `METEOCONTROL_ENABLE_WRITE_TOOLS`, `METEOCONTROL_MIN_INTERVAL_MS` or `METEOCONTROL_CACHE` produces a warning in the log and the default applies.

### Pin a version

With `npx -y meteocontrol-vcom-mcp-server`, `npx` fetches the package when the client starts the server. To avoid automatic upgrades, pin the version:

```json
"args": ["-y", "meteocontrol-vcom-mcp-server@1.1.3"]
```

## Step 4: Check that it works

1. Restart the client.
2. Ask: "List my meteocontrol systems."
3. The assistant calls `get_systems` and shows your systems.

If a credential is missing, the tool returns this error:

```text
Missing required environment variables: METEOCONTROL_API_KEY, METEOCONTROL_PASSWORD.
The server tried to load environment variables from a .env file.
Please ensure this file exists and contains the required credentials.
Alternatively, provide them via the 'env' object in your MCP configuration.
Restart the MCP server after changing credentials.
```

The first line lists the variables that are missing. Add them to the `env` object and restart the client. You can ignore the `.env` file hint when you use the client configuration.

Developers can also run the read-only `npm run smoke` check from a clone of the repository. See [Smoke Check](../README.md#smoke-check-live-api-read-only).

## Using it

You write normal questions. The assistant picks the tools.

Terms:

- **`systemKey`**: the unique key of a system, for example `E1234`. `get_systems` returns it. You can use the system name in your question. The assistant looks up the key.
- **Measurement abbreviation**: the short code of a measurement type, for example `E_Z_EVU` for energy. `get_abbreviations` lists the codes that exist for one system. Codes differ between systems, so the assistant asks for them per system.
- **Resolution**: the time step of the data, for example `hour` or `day`. Longer steps allow longer date ranges. See [Date ranges](#date-ranges).
- **Relative dates**: for "yesterday" or "last 2 days", the assistant calls `get_current_time` first. It then calculates the dates.
- **Device**: an inverter, sensor, meter, status device, string box, tracker, battery or power plant controller. `get_devices` lists them per type and returns the device IDs.
- **Performance ratio (PR) and availability**: VCOM calculates them. The assistant reads them with `get_measurements` and `source` `calculations`. The targets come from `get_kpi_targets`.

### Example prompts

| Prompt | Tools used |
|--------|------------|
| "Show me all my systems." | `get_systems`, optionally `get_system_details` and `get_technical_data` |
| "How much energy did system E1234 produce yesterday?" | `get_current_time`, `get_abbreviations`, `get_measurements` |
| "Show the daily energy of system E1234 for January." | `get_abbreviations`, `get_measurements` with `resolution` `day` |
| "When did system E1234 last send data?" | `get_last_data_input` |
| "Are there gaps in the data of system E1234 last week?" | `get_measurements` (for gaps in a period) |
| "What is the power forecast for system E1234 for the next 24 hours?" | `get_current_time`, `get_forecast` |
| "Compare the irradiance of system E1234 with satellite irradiance for last week." | `get_satellite_irradiance`, `get_measurements`, `get_abbreviations` |
| "Which open tickets with high priority exist for system E1234?" | `get_tickets` |
| "Show the readings of the virtual meters of system E1234 for last month." | `get_virtual_meters`, `get_virtual_meter_readings` |
| "Show the AC power of the inverters of system E1234 yesterday." | `get_devices` (inverters), `get_device_abbreviations`, `get_device_measurements` |
| "Is the performance ratio of system E1234 in March above target?" | `get_measurements` with `source` `calculations` (`PR`), `get_kpi_targets` |
| "Which inverter of system E1234 has the lowest PR this month?" | `get_devices`, `get_inverter_pr` |
| "Rank all my systems by performance ratio for last month." | `get_portfolio_abbreviations`, `get_portfolio_measurements` |
| "Which open alarms with critical severity exist across my portfolio?" | `get_alarms` with `status` open and `severity` critical |
| "Investigate ticket 4711: what happened and how much yield was lost?" | `get_ticket` with comments, outage and yield losses, `get_alarms`, `get_device_measurements` |
| "How much CO2 did system E1234 save so far?" | `get_environmental_savings` |
| "Compare the measured energy of system E1234 with the simulation for last week." | `get_measurements`, `get_simulation` |

`get_last_data_input` shows only the time of the last data push. For gaps in a period, the assistant has to read the measurements.

### Prompts

The server offers three prompts. A prompt is a ready-made task with a fixed list of tool calls. You give only the arguments.

| Prompt | Arguments | What it does |
|--------|-----------|--------------|
| `system_health_check` | `systemKey` | Checks the last data input, open alarms, open tickets and the previous full day's energy against the simulation. Ends with a status and a next action. |
| `monthly_performance_report` | `systemKey`, `month` (`YYYY-MM`) | Reports energy, PR and availability against the KPI targets, and lists the tickets of the month. |
| `investigate_ticket` | `ticketId` | Loads a ticket with all details, finds its alarms and inspects the inverter data around the outage. |

How you start a prompt depends on the client. Many clients list the prompts of a server as prompt templates, in an attachment menu, or as slash commands. You choose the prompt, fill in the arguments and send it. The client then adds the task text to the chat, and the assistant runs the tool calls. If your client does not show prompts, ask the same question in plain words, for example "Run a health check for system E1234".

### Server instructions

When the client connects, the server sends short usage instructions. They tell the assistant where to find IDs, how long a date range may be and how to read PR and availability. You do not have to do anything. Whether the client passes them to the assistant depends on the client.

### Date ranges

Each data tool limits how long the range between start and end may be. The limit depends on the resolution. It applies to `get_measurements`, `get_satellite_irradiance`, `get_simulation`, `get_portfolio_measurements` and the device tools.

| Resolution | Maximum range |
|------------|---------------|
| `minute` (device tools only) | 1 day |
| `interval`, `fifteen-minutes`, `thirty-minutes`, `hour` | 31 days |
| `day` | 60 days |
| `month` | 1 year |
| `year` | no limit |

Other limits:

- `get_bulk_measurements`, `get_device_bulk_measurements`: at most 24 hours, for every resolution.
- Status devices (`deviceType` `statuses`) in the device tools: at most 24 hours, and no resolution.
- `get_forecast` with `from` and `to`: at most 1 month, and future values at most 96 hours from now.
- `get_inverter_pr`: 60 days with `day`, 1 year with `month`.

The `minute` resolution works only on blue'Log XM/XC with firmware 2.0 or higher. The satellite irradiance tool does not offer `minute` resolution.

A date without a time, such as `2026-02-01`, counts as 00:00:00 UTC of that day in these checks. This applies to the tools above and to `get_virtual_meter_readings`. `get_inverter_pr` needs a date without a time. Other parameters need a full datetime such as `2026-02-01T00:00:00Z`: `from` and `to` of `get_forecast`, the date filters of `get_tickets` and `get_alarms`, `createdAt` and `rectifiedAt`. A datetime without a UTC offset also counts as UTC. The server sends your value unchanged to VCOM.

To cover all of January with the `day` resolution, use `from=2026-01-01` and `to=2026-02-01`. That range is 31 days long and fits the 60-day limit. If you use `to=2026-01-31`, the end of the range is the start of 31 January.

If a range is too long, the tool returns an error and the assistant can split the request. For bulk and status requests a coarser resolution does not help. The assistant must split the range.

### Tickets

`get_tickets` returns the VCOM ticket fields: `id`, `systemKey`, `designation`, `description`, `summary`, `createdAt`, `lastChangedAt`, `rectifiedAt`, `status`, `priority`, `fieldService` and `severity`.

You can filter by `systemKey`, `status`, `priority`, `severity`, `assignee`, and by the ranges `createdAt` and `lastChangedAt`. Known statuses are `open`, `closed`, `deleted`, `assigned` and `inProgress`. VCOM can offer customized statuses. The status filter accepts them.

### Alarms and ticket details

`get_alarms` returns open alarms by default. VCOM returns at most the 1000 most recently updated alarms, so filter by system, severity or time. `get_ticket` returns one ticket and, on request, its comments, history, outage and yield losses. `get_ticket_causes` lists the valid values for the `cause` field of the write tools.

Alarm texts and ticket comments are written by people and systems in VCOM. The assistant reads them as data. Be careful with texts from unknown sources.

### Resources

The server also offers two read-only resources:

- `vcom://systems`: the list of all systems.
- `vcom://systems/{systemKey}/technical-data`: the technical data of one system.

The full tool reference is in [API.md](API.md).

## API quota and speed

VCOM limits the number of API calls per minute and per day. The limits depend on your API plan. The server paces its requests so that it stays within the per-minute limit.

### Recommended request interval

The server waits at least `METEOCONTROL_MIN_INTERVAL_MS` milliseconds between two requests. The default is 2000 ms, which is 30 requests per minute. This matches the Basic plan. Other plans allow a shorter interval:

| Plan | Calls per minute | Recommended `METEOCONTROL_MIN_INTERVAL_MS` |
|------|-----------------:|--------------------------------------------:|
| API 500 (Basic) | 30 | 2000 |
| API 10 000 (Professional) | 90 | 700 |
| API 100 000 (Premium) | 270 | 250 |
| API 150 000 (Contact Sales) | 360 | 200 |

Set the value in the `env` object of your client configuration, for example `"METEOCONTROL_MIN_INTERVAL_MS": "700"`. A shorter interval makes multi-step questions faster. A value that is too short can cause 429 responses.

### What costs quota

- Each tool call that reaches VCOM costs at least one API call against your daily quota.
- Device and portfolio tools can be expensive. A question about "all inverters of all systems" can need one `get_devices` call per system and several measurement calls. Prefer `get_portfolio_measurements` for rankings, `get_device_bulk_measurements` for many devices of one type, and narrow filters for `get_alarms`.
- `get_ticket` makes one extra call for each part you request (`comments`, `history`, `outage`, `yieldLosses`).
- `get_measurements` makes one API call per 5 measurement types. 12 types need 3 calls. The calls run one after another. After the first error, the server sends no more calls.
- The login request has its own, lower limit (10 per minute according to the VCOM documentation). The server reuses the access token and renews it with the refresh token, so it logs in rarely.
- Failed reads (`GET`) are retried up to 3 attempts in total, with increasing waits. Each retry sends another request. Write requests (`POST` and `PATCH`) are retried only on 429.

### Cache

The server keeps some answers in memory, so repeated questions do not use quota:

| Data | Tool | Kept for |
|------|------|----------|
| System list | `get_systems`, `vcom://systems` | 10 minutes |
| System details | `get_system_details` | 10 minutes |
| Technical data | `get_technical_data`, technical-data resource | 1 hour |
| Measurement abbreviations | `get_abbreviations` | 24 hours |
| Device lists and details | `get_devices` | 1 hour |
| Device abbreviations | `get_device_abbreviations` | 24 hours |
| Portfolio abbreviations | `get_portfolio_abbreviations` | 24 hours |
| KPI targets | `get_kpi_targets` | 1 hour |
| Ticket causes | `get_ticket_causes` | 24 hours |

Measurements, forecasts, alarms, tickets and the last data input are never cached. The cache lives in the server process (at most 500 entries and 50 MB total) and is empty after a restart. Set `METEOCONTROL_CACHE` to `false` to turn it off.

### Rate-limit handling

VCOM reports the remaining requests in the headers of every response. The server uses them:

- When the per-minute limit is used up, the server holds back all requests until the minute window resets (at most 65 seconds). You see a delay, not an error.
- When VCOM rejects a request with a 429 because the daily quota is used up, or any response reports `X-RateLimit-Remaining-Day: 0`, the server does not retry. It returns this error: `Error in <tool>: Daily API quota exhausted. It resets at <time>.` Until that time, every tool call that needs VCOM returns the same error without a request. If VCOM gives no reset time, the block lasts 60 seconds. It never lasts longer than 24 hours.
- A 429 waits for the minute reset only when VCOM sends a reset time in the future. Otherwise the server waits with an increasing delay and tries again.
- The server measures the reset times against the `Date` header of the VCOM response. A wrong clock on your computer does not matter.

### Size limits

- Output over 200,000 characters is truncated. The result ends with a note.
- Responses from the VCOM API over 20 MB are rejected.

## Write tools (optional)

Two tools change data in VCOM:

- `create_ticket` creates a ticket. It needs `systemKey` and `designation`. `createdAt` defaults to the current time. You can also set `description`, `summary`, `priority`, `status`, `assignee`, `cause`, `includeInReports` and `fieldService`.
- `update_ticket` changes fields of an existing ticket. It needs `ticketId` (digits only) and at least one field to change. Besides the fields above, it accepts `designation` and `rectifiedAt`.

They are off by default. This prevents an assistant, or a prompt hidden in API data, from changing tickets by mistake.

To enable them:

1. Add `"METEOCONTROL_ENABLE_WRITE_TOOLS": "true"` to the `env` object.
2. Restart the client.

MCP clients can use the tool annotations of these tools to ask for your confirmation before a call. Whether and how this happens depends on the client.

## Troubleshooting

| Symptom | Cause | Fix |
|---------|-------|-----|
| `Invalid MeteoControl username or password.` | The login was rejected. The username, the password or the API key is wrong, or the user is locked. After this error the server does not try to log in again for 60 seconds. | Check all three values. Test the username and password in VCOM. Check that the user is not locked. Restart the client after you correct the values. |
| `Error in <tool>: Authentication failed - please check your API key and credentials` | The API rejected the request with status 401. | Check the API key and VCOM user credentials. Check that the key was not invalidated in VCOM. |
| `Error in <tool>: Access denied - this feature may not be enabled for your API key` | Status 403. The feature is not in your plan, or the VCOM user lacks the rights. For `get_forecast`, the requested `category` can be above your forecast contract. | Check the plan and the rights of the VCOM user. For forecasts, leave out `category` or choose a lower one. |
| `Error in <tool>: Resource not found - please check the IDs provided` | Status 404. The `systemKey` or an ID is wrong, or the user cannot access the system. | Ask for the system list again. Use the exact `systemKey`. |
| `Error in <tool>: Daily API quota exhausted. It resets at <time>.` | The daily call quota of your API plan is used up. | Wait until the time in the message. Use fewer or shorter queries. Consider a larger plan. |
| `Error in <tool>: Rate limit exceeded - please try again later` | Status 429 from the per-minute limit, after the server retried. The interval is too short for your plan. | Increase `METEOCONTROL_MIN_INTERVAL_MS`. See [Recommended request interval](#recommended-request-interval). Request fewer measurement types. |
| `Error in <tool>: Network error: No response received from MeteoControl API.` | No connection to the API. | Check your internet connection and any firewall or proxy. Behind a corporate proxy on Node.js 24, set `NODE_USE_ENV_PROXY=1` alongside `HTTPS_PROXY`. |
| `Missing required environment variables: ...` | A credential is missing in the `env` object. | Add the named variables. Restart the client. |
| `Invalid range: <start> must not be after <end>.` | The start date is later than the end date. | Correct the dates or ask again. |
| `Invalid range: the maximum span for resolution "<resolution>" is <limit>. ...` | The date range is longer than the limit for this resolution. | Shorten the range, use a longer resolution, or ask for several smaller ranges. For bulk and status requests, split the range. See [Date ranges](#date-ranges). |
| `Invalid range: the maximum span for forecasts is 1 month. Split the range.` | The forecast range is longer than 1 month. | Use a range of at most 1 month. |
| `Forecasts are limited to 96 hours into the future. Choose an end time within 96 hours from now.` | The end of the forecast range is more than 96 hours from now. | Check the current UTC time with `get_current_time`, then use an earlier end time. |
| `Provide both from and to, or neither.` | `get_forecast` or `get_environmental_savings` got only one of `from` and `to`. | Give both, or omit both. |
| `Provide at least one field to update.` | `update_ticket` got only a `ticketId`. | Name at least one field to change. |
| `Date must be a valid calendar date in YYYY-MM-DD or ISO 8601 format` | The date does not exist, for example `2025-02-30`. | Use a real date. |
| `Only letters, digits, '.', '_' and '-' are allowed.` | A `systemKey`, `deviceId` or measurement abbreviation contains other characters, for example a comma or a slash. The value `.` or `..` is also rejected. | Use the exact ID from VCOM. List abbreviations with `get_abbreviations`. |
| `Must be an ISO 8601 datetime such as 2026-01-01T00:00:00Z.` | A datetime-only parameter got a date without a time. | Add the time, for example `2026-01-01T00:00:00Z`. |
| `ticketId must contain digits only.` (also `alarmId`, `ticketIds`) | A ticket or alarm ID contains other characters. | Use the numeric ID from `get_tickets` or `get_alarms`. |
| `Status devices do not support a resolution. Omit resolution.` | A device tool got `deviceType` `statuses` with a `resolution`. | Omit `resolution`. |
| `Calculations support the resolutions day, month and year. ...` | `get_measurements` with `source` `calculations` and a finer resolution. | Use `day`, `month` or `year`, or set `source` to `basics`. |
| `Error in <tool>: Request cancelled.` | A local wait stopped after cancellation. A sent write can still complete, and MCP may not deliver this result. | Check the ticket before retrying a cancelled write. |
| `Error in <tool>: Response exceeded the size limit. Please narrow the date range or request fewer measurement types.` | The response is larger than 20 MB. | Use a shorter date range or fewer measurement types. |
| Output ends with `[Truncated: response exceeded 200000 characters. ...]` | The result is longer than 200,000 characters. | Use a shorter date range or fewer measurement types. |
| `npx` not found, or the server fails to start | Node.js is not installed, is older than version 22, or the client does not find it. | Install Node.js 22 or newer. Run `node --version` in a new terminal. Restart the client. |
| The server does not appear in the client | The configuration has a JSON error, or the client was not restarted. | Check commas, quotes and brackets. Restart the client completely. |

### Where to find logs

The server writes JSON logs to stderr. Your client collects them.

- Claude Desktop on macOS: `~/Library/Logs/Claude/mcp*.log`
- Claude Desktop on Windows: `%APPDATA%\Claude\logs\mcp*.log`

Set `LOG_LEVEL` to `debug` for more detail.

## Security checklist

- Use a dedicated VCOM user for the API. Give it only the rights it needs.
- Keep write tools off unless you need them.
- Protect the client configuration file. It contains the password in plain text. Do not share it, do not commit it to a repository and do not sync it to shared folders.
- If the API key leaks, invalidate it in VCOM and create a new one. Then update the configuration.
- Do not paste credentials into chats or GitHub issues.
- Keep the audit log on (`ENABLE_AUDIT_LOG`, default `true`). It writes the tool name, the sanitized parameters, the status and the duration of every call to stderr.

## Updating and removing

- Update: `npx` fetches the package when the client starts the server. Without a pinned version, this can bring a newer release. With a pinned version, change the number in `args` and restart the client. See [Pin a version](#pin-a-version).
- Remove: delete the `meteocontrol` entry from `mcpServers` in the client configuration. Then restart the client. If you created a dedicated VCOM user or API key only for this purpose, remove or invalidate them in VCOM.
