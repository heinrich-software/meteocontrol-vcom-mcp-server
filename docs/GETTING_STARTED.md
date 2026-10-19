# Getting Started

This guide shows how to connect an AI assistant to your meteocontrol VCOM data with `meteocontrol-vcom-mcp-server`. It is written for solar and PV professionals. You do not need to be a developer.

> This is an independent community project. It is not affiliated with or endorsed by meteocontrol GmbH.

## What you need

| Item | Notes |
|------|-------|
| VCOM partner account | You must be an existing VCOM partner. |
| VCOM API key | Created in VCOM. See [Step 1](#step-1-get-vcom-api-access). |
| VCOM user account | Username and password of an existing VCOM user. |
| Node.js 20 or newer | See [Step 2](#step-2-install-nodejs). |
| An MCP client | Claude Desktop, Claude Code, OpenAI Codex CLI or Google Gemini CLI. |

The server reads data from the VCOM Cloud API. By default it is read-only. Ticket writes (`create_ticket`, `update_ticket`) are off until you turn them on. See [Write tools](#write-tools-optional).

## Step 1: Get VCOM API access

### Prerequisites

- You must be an existing VCOM partner.
- You need the "User group administrator" role to create an API key.

### Create the API key

Create the key in VCOM at portfolio level.

1. In VCOM, open "Portfolio settings" > "Administration" > "VCOM API".
2. Enter a description.
3. Select an API plan.
4. Select "Create paid API key".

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

1. Download the LTS version of Node.js (20 or newer) from <https://nodejs.org>.
2. Run the installer.
3. Open a new terminal window (Terminal on macOS, Command Prompt or PowerShell on Windows).
4. Run `node --version`. The output must start with `v20` or a higher number.

`npx` is part of Node.js. You do not install it separately.

## Step 3: Add the server to your MCP client

The steps below use Claude Desktop. For other clients, use the README sections:

- [Claude Code](../README.md#quick-start-claude-desktop--claude-code)
- [OpenAI Codex CLI](../README.md#quick-start-openai-codex-cli)
- [Google Gemini CLI](../README.md#quick-start-google-gemini-cli)

1. Open the Claude Desktop configuration file:
   - macOS: `~/Library/Application Support/Claude/claude_desktop_config.json`
   - Windows: `%APPDATA%\Claude\claude_desktop_config.json`
2. Add the server to the `mcpServers` object. Replace the three placeholder values.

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

### Optional variables

| Variable | Default | Effect |
|----------|---------|--------|
| `METEOCONTROL_ENABLE_WRITE_TOOLS` | `false` | Set to the exact text `true` to register `create_ticket` and `update_ticket`. Any other value keeps them off. |
| `LOG_LEVEL` | `info` | One of `debug`, `info`, `warn`, `error`. An invalid value falls back to `info`. |
| `ENABLE_AUDIT_LOG` | `true` | Set to `false` to turn off audit log lines. |

Add optional variables to the same `env` object.

### Pin a version

With `npx -y meteocontrol-vcom-mcp-server`, `npx` fetches the package when the client starts the server. To avoid automatic upgrades, pin the version:

```json
"args": ["-y", "meteocontrol-vcom-mcp-server@1.4.0"]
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
- **Measurement abbreviation**: the short code of a measurement type, for example `E_Z_EVU` for energy. `get_abbreviations` lists all codes.
- **Relative dates**: for "yesterday" or "last 2 days", the assistant calls `get_current_time` first. It then calculates the dates.

### Example prompts

| Prompt | Tools used |
|--------|------------|
| "Show me all my systems." | `get_systems`, optionally `get_system_details` and `get_technical_data` |
| "How much energy did system E1234 produce yesterday?" | `get_current_time`, `get_abbreviations`, `get_measurements` |
| "When did system E1234 last send data?" | `get_last_data_input` |
| "Are there gaps in the data of system E1234 last week?" | `get_measurements` (for gaps in a period) |
| "What is the yield forecast for system E1234 for the next 24 hours?" | `get_forecast` |
| "Compare the irradiance of system E1234 with satellite irradiance for last week." | `get_satellite_irradiance`, `get_measurements`, `get_abbreviations` |
| "Which open tickets exist for system E1234?" | `get_tickets` |
| "Show the readings of the virtual meters of system E1234 for last month." | `get_virtual_meters`, `get_virtual_meter_readings` |

`get_last_data_input` shows only the time of the last data push. For gaps in a period, the assistant has to read the measurements.

### Resources

The server also offers two read-only resources:

- `vcom://systems`: the list of all systems.
- `vcom://systems/{systemKey}/technical-data`: the technical data of one system.

The full tool reference is in [API.md](API.md).

## API quota and speed

- Each tool call costs at least one API call against your daily quota.
- `get_measurements` makes one API call per measurement type.
- The first request after a start also sends a login request.
- The server sends at most one request per second.
- The server retries failed reads (network errors and status 429, 500, 502, 503, 504) up to 3 attempts in total, with increasing waits. Each retry sends another request.
- The server retries a `POST` request only on 429.

The Basic plan allows 30 calls per minute. The server's pace of one request per second is 60 per minute, which is higher. Bursts can therefore cause 429 responses. The server retries them with backoff. If you see rate-limit errors, ask for fewer measurement types or shorter date ranges.

Size limits:

- Output over 200,000 characters is truncated. The result ends with a note.
- Responses from the VCOM API over 20 MB are rejected.

## Write tools (optional)

Two tools change data in VCOM:

- `create_ticket` creates a support ticket.
- `update_ticket` changes the status, title or description of a ticket.

They are off by default. This prevents an assistant, or a prompt hidden in API data, from changing tickets by mistake.

To enable them:

1. Add `"METEOCONTROL_ENABLE_WRITE_TOOLS": "true"` to the `env` object.
2. Restart the client.

MCP clients can use the tool annotations of these tools to ask for your confirmation before a call. Whether and how this happens depends on the client.

## Troubleshooting

| Symptom | Cause | Fix |
|---------|-------|-----|
| `Invalid MeteoControl username or password.` | The login was rejected. The username, the password or the API key is wrong, or the user is locked. | Check all three values. Test the username and password in VCOM. Check that the user is not locked. |
| `Authentication failed - please check your API key in <tool>` | The API rejected the request with status 401. | Check the API key. Check that the key was not invalidated in VCOM. |
| `Access denied - this feature may not be enabled for your API key in <tool>` | Status 403. The feature is not in your plan, or the VCOM user lacks the rights. | Check the plan and the rights of the VCOM user. |
| `Resource not found - please check the IDs provided in <tool>` | Status 404. The `systemKey` or an ID is wrong, or the user cannot access the system. | Ask for the system list again. Use the exact `systemKey`. |
| `Rate limit exceeded - please try again later in <tool>` | Status 429. A rate limit was reached. | Wait. Request fewer measurement types or shorter ranges. Compare your usage with your plan. |
| `Network error: No response received from MeteoControl API in <tool>.` | No connection to the API. | Check your internet connection and any firewall or proxy. |
| `Missing required environment variables: ...` | A credential is missing in the `env` object. | Add the named variables. Restart the client. |
| `Invalid range: <start> must not be after <end>.` | The start date is later than the end date. | Correct the dates or ask again. |
| `Date must be a valid calendar date in YYYY-MM-DD or ISO 8601 format` | The date does not exist, for example `2025-02-30`. | Use a real date. |
| `Only letters, digits, '.', '_' and '-' are allowed.` | A `systemKey`, `ticketId` or `deviceId` contains other characters. The value `.` or `..` is also rejected. | Use the exact ID from VCOM. |
| `Response exceeded the size limit in <tool>. Please narrow the date range or request fewer measurement types.` | The response is larger than 20 MB. | Use a shorter date range or fewer measurement types. |
| Output ends with `[Truncated: response exceeded 200000 characters. ...]` | The result is longer than 200,000 characters. | Use a shorter date range or fewer measurement types. |
| `npx` not found, or the server fails to start | Node.js is not installed, is older than version 20, or the client does not find it. | Install Node.js 20 or newer. Run `node --version` in a new terminal. Restart the client. |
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
