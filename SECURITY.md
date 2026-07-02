# Security Policy

## Supported Versions

| Version | Supported |
| ------- | --------- |
| 1.x     | ✅        |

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
