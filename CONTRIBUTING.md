# Contributing to MeteoControl VCOM MCP Server

Thank you for considering a contribution. This document describes the development setup, quality gates and pull request process.

By participating, you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md). Report security issues privately as described in [SECURITY.md](SECURITY.md). Do not open public issues for them.

## Development Setup

1.  **Node.js**: Install Node.js 20 or later.
2.  **Clone & Install**:
    ```bash
    git clone https://github.com/heinrich-software/meteocontrol-vcom-mcp-server.git
    cd meteocontrol-vcom-mcp-server
    npm install
    ```
3.  **Environment**: Create a `.env` file based on `.env.example`:
    ```bash
    cp .env.example .env
    ```
    Set all three credentials: `METEOCONTROL_API_KEY`, `METEOCONTROL_USERNAME` and `METEOCONTROL_PASSWORD`.
    Never commit `.env`. Never paste real credentials into issues or pull requests.
4.  **Husky**: Pre-commit hooks are installed automatically. They run lint and format checks on staged files.

## Quality Gates

CI runs these commands. All of them must pass:

```bash
npm run typecheck
npm run lint
npm run format:check
npm run test:ci
npm run build
```

`npm run check` runs typecheck, lint and tests as a quick local check.

New features need unit tests. Tests must not call the live API.

## Coding Standards

- **TypeScript**: Use strict types.
- **Zod**: Validate every tool parameter with Zod.
- **Modularity**: Follow the existing domain split in `src/api/`.
- **Security**: Never log API keys or other sensitive data. `sanitizeParams` (in `src/tools/shared.ts`) redacts audit log parameters. `sanitizeErrorMessage` (in `src/utils/logger.ts`) sanitizes error messages.
- **Logging**: Write all logs to `stderr` through the `Logger` class. `stdout` is reserved for the MCP protocol.
- **Write tools**: A new tool that changes data must be opt-in behind `METEOCONTROL_ENABLE_WRITE_TOOLS` and must carry correct MCP annotations (`readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`).

## Commit Messages

Use [Conventional Commits](https://www.conventionalcommits.org/): `feat:`, `fix:`, `docs:`, `chore:`, `ci:`, `test:`, `refactor:`.

## Pull Request Process

1.  Make sure all quality gates pass locally.
2.  Update `README.md`, `docs/` and `CHANGELOG.md` if you add features or change behavior.
3.  Describe what changed and why in the pull request.
4.  A maintainer reviews the pull request.

## Questions and Feature Requests

Open an issue with the `question` or `enhancement` label.
