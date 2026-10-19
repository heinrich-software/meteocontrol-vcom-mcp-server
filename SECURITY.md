# Security Policy

## Supported Versions

| Version | Supported |
| ------- | --------- |
| 1.4.x   | ✅        |
| < 1.4   | ❌        |

Versions before 1.4 are not supported. They can create duplicate tickets when a `POST` is retried after a timeout, and they expose the ticket write tools by default.

## Reporting a Vulnerability

Please report vulnerabilities privately via GitHub Security Advisories:
https://github.com/heinrich-software/meteocontrol-vcom-mcp-server/security/advisories/new

Fallback contact: heinrich.soft@gmail.com

- You will receive an acknowledgement within 72 hours.
- Coordinated disclosure: we ask for up to 90 days before public disclosure.

## Scope Notes

This server holds meteocontrol VCOM credentials via environment variables
(`METEOCONTROL_API_KEY`, `METEOCONTROL_USERNAME`, `METEOCONTROL_PASSWORD`).
Reports concerning credential handling, log sanitization, or input validation
are especially welcome. Never include real credentials in reports.

## Threat Model

The server runs locally over stdio and sends requests to the meteocontrol VCOM API with the credentials of its operator. The LLM client and the data returned by the API are not trusted.

- **Prompt injection via API data**: Ticket texts, system labels and other values returned by VCOM are passed to the LLM unchanged. They can contain instructions aimed at the model. Mitigation: the server registers only read-only tools by default, so injected instructions cannot change data in VCOM. Tool annotations let clients ask for confirmation.
- **Write tools are opt-in**: `create_ticket` and `update_ticket` are registered only when `METEOCONTROL_ENABLE_WRITE_TOOLS=true`. Enable them only if you accept that the LLM can create and modify tickets with your VCOM account.
- **Credentials only via environment**: `METEOCONTROL_API_KEY`, `METEOCONTROL_USERNAME` and `METEOCONTROL_PASSWORD` come from the process environment (or a local `.env` file). They are not accepted as tool arguments, and there are no default or placeholder credentials. Missing credentials produce an error that names only the variable.
- **Logs on stderr with redaction**: All logs go to stderr. Stdout carries only MCP protocol messages. Error messages are sanitized: local file paths are removed, stack traces are dropped, and API errors map to fixed messages per HTTP status. Audit entries redact parameters whose names contain `key` or `secret` and truncate long strings. Audit logging can be turned off with `ENABLE_AUDIT_LOG=false`.
- **Input validation**: Tool arguments are validated with Zod (lengths, enums, calendar-valid dates, `from <= to`) before any API call. IDs that become URL path segments (`systemKey`, `ticketId`, `deviceId`) accept only letters, digits, `.`, `_` and `-`, and never `.` or `..`.
- **Resource exhaustion**: Regular requests and their retries are throttled to 1 per second (login requests and the single replay after a 401 are not throttled). Requests have a 30-second timeout and a bounded number of retries. API responses above 20,000,000 bytes are rejected, and tool output is capped at 200,000 characters.
- **Out of scope**: Compromise of the host or of the MCP client, theft of the `.env` file, and vulnerabilities in the VCOM API itself.
