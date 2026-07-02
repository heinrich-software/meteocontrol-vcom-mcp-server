# Contributing to MeteoControl VCOM MCP Server

First off, thank you for considering contributing to this project! It's people like you that make the MCP ecosystem better.

## 🛠️ Development Setup

1.  **Node.js**: Ensure you have Node.js 18+ installed.
2.  **Clone & Install**:
    ```bash
    git clone https://github.com/heinrich-software/meteocontrol-vcom-mcp.git
    cd meteocontrol-vcom-mcp
    npm install
    ```
3.  **Environment**: Create a `.env` file based on `.env.example`:
    ```bash
    cp .env.example .env
    ```
    Then, open `.env` and add your `METEOCONTROL_API_KEY`.
4.  **Husky**: Pre-commit hooks will be installed automatically. They ensure linting and formatting pass before you commit.

## 🧪 Testing

We value high test coverage. Please ensure any new features include unit tests.

```bash
# Run all tests
npm test

# Run tests in watch mode
npm test -- --watch

# Run all quality checks (types, lint, tests)
npm run check
```

## 📝 Coding Standards

- **TypeScript**: Use strict types whenever possible.
- **Zod**: Every tool parameter MUST be validated with Zod.
- **Modularity**: Follow the existing domain-split architecture in `src/api/`.
- **Security**: Never log API keys or sensitive user data. Use `sanitizeParams` and `sanitizeErrorMessage` from `src/utils/logger.ts`.
- **Logging**: All logs must go to `stderr` (via our `Logger` class) to preserve the MCP protocol on `stdout`.

## 🚀 Pull Request Process

1.  Ensure all tests and quality gates pass locally (`npm run check`).
2.  Update the `README.md` or `docs/` if you've added new features or changed behaviors.
3.  Create a pull request with a clear description of the "What" and "Why".
4.  One of the maintainers will review your PR as soon as possible.

## 💬 Community

If you have questions or want to discuss a new feature, please open an Issue with the `enhancement` or `question` label.

Thanks again for your contribution!
