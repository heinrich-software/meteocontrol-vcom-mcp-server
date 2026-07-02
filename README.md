# MeteoControl VCOM MCP Server

A Model Context Protocol (MCP) server for the MeteoControl VCOM API. This server enables LLMs (like Claude) to interact with your MeteoControl VCOM systems, retrieve energy measurements, manage tickets, and check system health.

[![CI](https://github.com/heinrich-software/meteocontrol-vcom-mcp-server/actions/workflows/ci.yml/badge.svg)](https://github.com/heinrich-software/meteocontrol-vcom-mcp-server/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/meteocontrol-vcom-mcp-server)](https://www.npmjs.com/package/meteocontrol-vcom-mcp-server)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Documentation](https://img.shields.io/badge/docs-reference-blue.svg)](docs/API.md)
[![Architecture](https://img.shields.io/badge/architecture-modular-green.svg)](docs/ARCHITECTURE.md)
[![Changelog](https://img.shields.io/badge/changelog-v1.2.0-orange.svg)](CHANGELOG.md)

## Features

- **Systems**: List assigned systems and retrieve technical metadata (serial numbers, labels).
- **Measurements**: Fetch energy, power, and other data (standard or bulk retrieval).
- **Forecasts**: Access yield forecasts for your systems.
- **Tickets**: Manage support tickets (list, create, update).
- **Virtual Meters**: Access virtual meter configurations and readings.
- **Production Ready**: Includes rate limiting, stderr logging, and resource-based state management.

### Security & Reliability (v1.2.0)

- **Input Validation**: Comprehensive Zod schema validation for all tool parameters
  - ISO 8601 date format validation
  - Range limits for pagination and time windows
  - String length constraints for user inputs
- **Error Sanitization**: Prevents information disclosure in error messages
  - File paths and sensitive data are redacted
  - Whitelisted error messages for common HTTP status codes
- **Retry Logic**: Automatic retry with exponential backoff for transient failures
  - Configurable retry attempts and delay
  - Handles 429 (rate limit), 5xx errors, and network issues
- **Request Timeout**: 30-second default timeout prevents hanging requests
- **Structured Logging**: JSON-formatted logs to stderr for easy parsing
- **Audit Logging**: Tool and resource access tracking for compliance

## Tools

### System Information
- `get_systems`: List all solar systems associated with your API key. Returns `systemKey` for other tools.
- `get_system_details`: Get detailed information for a specific system.
- `get_technical_data`: Retrieve detailed hardware info and serial numbers.
- `get_last_data_input`: Check when the system last pushed data.

### Measurements & Analytics
- `get_measurements`: Fetch specific data points for a time range.
- `get_bulk_measurements`: Efficiently download large amounts of measurement data.
- `get_satellite_irradiance`: Get satellite-based irradiance data for performance analysis.
- `get_abbreviations`: List available measurement types (abbreviations).

### Forecasts
- `get_forecast`: Retrieve yield forecasts for your systems.

### Tickets & Support
- `get_tickets`, `create_ticket`, `update_ticket`: Manage support tickets.

### Virtual Meters
- `get_virtual_meters`: List virtual meters for a system.
- `get_virtual_meter_readings`: Get readings for a specific virtual meter.

### Utility
- `get_current_time`: Returns the current UTC time. Helps the LLM calculate relative dates (e.g., "last 2 days").

---

## Integration

The server is a standard stdio MCP server — no manual installation or cloning is
required for any client. Just point your client at `npx -y meteocontrol-vcom-mcp-server`
and pass the three `METEOCONTROL_*` environment variables described below. Pick your
client:

- [Claude Desktop / Claude Code](#quick-start-claude-desktop--claude-code)
- [OpenAI Codex CLI](#quick-start-openai-codex-cli)
- [Google Gemini CLI](#quick-start-google-gemini-cli)

### Quick Start (Claude Desktop / Claude Code)

1.  **Open Configuration**:
    Open your Claude Desktop configuration file:
    - macOS: `~/Library/Application Support/Claude/claude_desktop_config.json`
    - Windows: `%APPDATA%\Claude\claude_desktop_config.json`

2.  **Add Configuration**:
    Add the server to your `mcpServers` object:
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

3.  **Restart & Test**:
    Restart Claude Desktop and test by asking:
    > "List my MeteoControl systems."

Alternatively, using the [Claude Code](https://docs.claude.com/en/docs/claude-code) CLI:
```bash
claude mcp add meteocontrol \
  --env METEOCONTROL_API_KEY=your_api_key_here \
  --env METEOCONTROL_USERNAME=your_username_here \
  --env METEOCONTROL_PASSWORD=your_password_here \
  -- npx -y meteocontrol-vcom-mcp-server
```

---

### Quick Start (OpenAI Codex CLI)

1.  **Add via CLI** (recommended):
    ```bash
    codex mcp add meteocontrol \
      --env METEOCONTROL_API_KEY=your_api_key_here \
      --env METEOCONTROL_USERNAME=your_username_here \
      --env METEOCONTROL_PASSWORD=your_password_here \
      -- npx -y meteocontrol-vcom-mcp-server
    ```

    Or edit `~/.codex/config.toml` directly:
    ```toml
    [mcp_servers.meteocontrol]
    command = "npx"
    args = ["-y", "meteocontrol-vcom-mcp-server"]

    [mcp_servers.meteocontrol.env]
    METEOCONTROL_API_KEY = "your_api_key_here"
    METEOCONTROL_USERNAME = "your_username_here"
    METEOCONTROL_PASSWORD = "your_password_here"
    ```

2.  **Restart & Test**:
    Restart Codex and ask it to list your MeteoControl systems.

> [!NOTE]
> ChatGPT's built-in connectors currently support hosted/remote MCP servers, not
> arbitrary local stdio processes. For a local server like this one, use Codex CLI.

---

### Quick Start (Google Gemini CLI)

1.  **Add via CLI** (recommended):
    ```bash
    gemini mcp add meteocontrol npx -y meteocontrol-vcom-mcp-server \
      --env METEOCONTROL_API_KEY=your_api_key_here \
      --env METEOCONTROL_USERNAME=your_username_here \
      --env METEOCONTROL_PASSWORD=your_password_here
    ```

    Or edit `~/.gemini/settings.json` directly (same shape as Claude Desktop):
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

2.  **Restart & Test**:
    Restart Gemini CLI and ask it to list your MeteoControl systems.

> [!TIP]
> Exact flag names for `codex mcp add` / `gemini mcp add` can change between CLI
> versions — run `codex mcp add --help` / `gemini mcp add --help` if a command above
> doesn't match your installed version. The config-file approach above always works.

---

### Manual Installation (Development)

If you want to run the server locally or contribute:

1.  **Clone & Install**:
    ```bash
    git clone https://github.com/heinrich-software/meteocontrol-vcom-mcp-server.git
    cd meteocontrol-vcom-mcp-server
    npm install
    ```

2.  **Environment Setup**:
    Copy the example environment file and fill in your credentials (API Key, Username, Password):
    ```bash
    cp .env.example .env
    ```

3.  **Build**:
    ```bash
    npm run build
    ```

    > [!IMPORTANT]
    > Always run `npm run build` after making changes to `.env` or the source code to ensure the changes are applied to the compiled files in `dist/`.

3.  **Local Config**:
    Add the server to your client's config using the absolute path to the build and the project directory (`cwd`). This ensures the `.env` file is loaded correctly. The `command`/`args`/`cwd` object below drops into the `mcpServers` object of `claude_desktop_config.json` or `~/.gemini/settings.json`, or the `[mcp_servers.meteocontrol-local]` table of `~/.codex/config.toml`, unchanged.

    ```json
    "meteocontrol-local": {
      "command": "node",
      "args": ["/ABSOLUTE/PATH/TO/meteocontrol-vcom-mcp-server/dist/index.js"],
      "cwd": "/ABSOLUTE/PATH/TO/meteocontrol-vcom-mcp-server"
    }
    ```

---

## Usage Guide & Examples

The MeteoControl VCOM API v2 requires three credentials:
1.  **API Key**: Provided by MeteoControl to partners.
2.  **Username**: Your VCOM portal username.
3.  **Password**: Your VCOM portal password.

The server use these to automatically perform an OAuth2 login flow.

> [!TIP]
> If your credentials contain special characters (like `#`), always wrap the values in quotes in your `.env` file or MCP configuration to ensure they are parsed correctly.

The primary identifier for all operations is the **`systemKey`**.

### 1. Finding your System Key
Ask the LLM: *"Show me my systems."* or use the `get_systems` tool. It will return a list of systems with their unique keys (e.g., `E1234`).

### 2. Fetching Measurements
To get measurements, you need the `systemKey` and the measurement abbreviation (e.g., `E_Z_EVU` for energy).

**Example Request:**
*"Fetch the energy production (E_Z_EVU) for system E1234 for the last 2 days."*

The LLM will:
1.  Check for the correct abbreviation using `get_abbreviations`.
2.  Call `get_measurements` with the `systemKey`, `startDate`, `endDate`, and `measurementType`.

### 3. Handling Relative Dates (e.g., "Last 2 Days")
LLMs sometimes struggle with the current date. To ensure accurate results for relative queries:
-   **Step 1**: The LLM should automatically call `get_current_time` to get the current UTC timestamp.
-   **Step 2**: Based on the result, it calculates the required `startDate` and `endDate` for the other tools.

### 4. Targeted Queries (Specific Systems)
If you want information for only one specific system:
-   Mention the **System Name** or **System Key** directly in your prompt.
-   Example: *"What is the current technical data for my system 'Berlin Solar'?"*
-   The LLM will first find the key for 'Berlin Solar' using `get_systems` and then use that key for all subsequent calls (like `get_technical_data` or `get_measurements`).

### 5. API Permissions & Errors
MeteoControl API keys can have limited permissions. The MCP server handles this gracefully:
-   **403 Forbidden**: If a tool returns an "Access Denied" error, the LLM will explain that this specific feature (e.g., Tickets or Forecasts) might not be enabled for your API key.
-   **404 Not Found**: If a system or resource is missing, the server will suggest checking the IDs or the system's availability.

### 6. Rate Limiting
To protect your API account, the server automatically throttles requests to 1 request per second. If the LLM tries to fetch too many things at once, you might notice a slight delay as the server queues the requests safely.

### 7. Resources
The server exposes "Resources" which represent the state of your systems. LLMs can "read" these instead of performing actions:
- `vcom://systems`: The list of all systems (JSON).
- `vcom://systems/{systemKey}/technical-data`: The full technical specs for a system.

## Development

### Running Tests
```bash
npm test
```

### Code Quality

This project uses comprehensive tooling for code quality:

```bash
# Run all quality checks (typecheck + lint + tests)
npm run check

# Type checking
npm run typecheck

# Linting
npm run lint
npm run lint:fix    # Auto-fix issues

# Formatting
npm run format:check
npm run format      # Auto-format
```

### Pre-commit Hooks

The project uses Husky with lint-staged to ensure code quality before commits:
- ESLint with auto-fix runs on all staged TypeScript files
- Prettier formats code automatically

### Configuration

The VcomClient supports custom configuration:

```typescript
import { VcomClient, VcomClientConfig } from "./api/vcomClient";

const config: VcomClientConfig = {
  timeout: 30000,        // Request timeout in ms (default: 30000)
  maxRetries: 3,         // Max retry attempts (default: 3)
  retryBaseDelay: 1000,  // Base delay for exponential backoff (default: 1000)
  retryStatusCodes: [429, 500, 502, 503, 504]  // Status codes to retry
};

const client = new VcomClient(apiKey, { 
  ...config, 
  username: "your_username", 
  password: "your_password" 
});
```

### Logging

Logs are written to stderr in JSON format to avoid interfering with MCP protocol on stdout:

```json
{
  "timestamp": "2025-01-08T10:30:00.000Z",
  "level": "info",
  "message": "API request completed",
  "context": "VcomClient",
  "data": { "duration": 150 }
}
```

Enable audit logging via environment variable:
```bash
export LOG_LEVEL=debug
export ENABLE_AUDIT=true
```

---

## 🗺️ Roadmap

We have exciting plans for the future of this MCP server:
- [ ] **Caching**: Implement a clever caching layer to reduce API calls for static metadata.
- [ ] **Dashboard Integration**: Add tools for higher-level performance analysis (e.g., PR calculation).
- [ ] **More Systems**: Enhanced support for bulk operations across hundreds of systems.
- [ ] **Grafana Support**: Exporting data in formats easier to consume by external dashboards.

## 🤝 Contributing

Contributions are what make the open-source community such an amazing place to learn, inspire, and create. Any contributions you make are **greatly appreciated**.

Please see our [CONTRIBUTING.md](CONTRIBUTING.md) for details on our code of conduct, and the process for submitting pull requests to us.

1. **Fork** the Project
2. Create your **Feature Branch** (`git checkout -b feature/AmazingFeature`)
3. **Commit** your Changes (`git commit -m 'feat: add some AmazingFeature'`)
4. **Push** to the Branch (`git push origin feature/AmazingFeature`)
5. Open a **Pull Request**

## ❤️ Support & Follow

If you find this project useful, please consider:
- Giving it a ⭐ on [GitHub](https://github.com/heinrich-software/meteocontrol-vcom-mcp)
- Following the repository for updates
- Sharing it with other solar energy professionals

## 📄 License

Distributed under the MIT License. See `LICENSE` for more information.

---
© 2026 [heinrich-software](https://github.com/heinrich-software)
