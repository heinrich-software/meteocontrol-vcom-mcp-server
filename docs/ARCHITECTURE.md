# Architecture Documentation

This document describes the technical design and internal workings of the MeteoControl VCOM MCP Server.

## 📦 Module Structure

The server entry point and the MCP server definition are split into two modules:

- **`src/index.ts`**: The process bootstrap. Contains the shebang (`#!/usr/bin/env node`), loads environment variables via `dotenv`, constructs the `Logger` and `VcomClient`, emits a startup warning if credentials are missing, calls `createServer()`, and connects the resulting server to a `StdioServerTransport`.
- **`src/server.ts`**: Exports `createServer(client: VcomClient, logger: Logger): McpServer`, a factory that registers all 15 tools and 2 resources against the injected client and logger. Keeping tool/resource registration independent of module-level globals allows the server to be instantiated against mock clients in tests (see `src/server.test.ts`, which drives the server over an `InMemoryTransport`).

## 🏗️ Modular Client Design

The API client is structured into specialized domain modules to ensure maintainability and scalability.

```mermaid
graph TD
    Client[VcomClient Facade]
    Base[BaseClient]
    Systems[SystemsClient]
    Measurements[MeasurementsClient]
    Tickets[TicketsClient]
    
    Client --> Systems
    Client --> Measurements
    Client --> Tickets
    
    Systems --> Base
    Measurements --> Base
    Tickets --> Base
```

- **BaseClient**: Contains the core logic for [Axios](https://axios-http.com/) configuration, OAuth2 authentication flow (login/token management), request retries with exponential backoff, and the intelligent throttling queue. It automatically attaches the `X-API-KEY` header and manages the `Authorization: Bearer` token.
- **Domain Clients**: Each specialized client (e.g., `MeasurementsClient`) handles a subset of the VCOM API, making the codebase easier to navigate.
- **Facade**: `VcomClient.ts` aggregates all methods from domain clients into a single entry point, providing a clean interface for the MCP server.

## ⚡ Throttling & Performance

To comply with the MeteoControl API rate limits (default 1 request/second) while still allowing parallelized workflows, we use a "Next-Available-Slot" queuing system.

### How it works:
1. When multiple requests are triggered (e.g., via `Promise.all`), they all call the `throttle()` method in `BaseClient`.
2. The `throttle()` method calculates the exact timestamp the next request is allowed to start based on `lastRequestTime + minInterval`.
3. It updates `lastRequestTime` immediately and returns a timer promise.
4. This allows multiple requests to overlap in time: Request 2 can start its request phase exactly 1 second after Request 1 started, regardless of whether Request 1 has finished.

### Result:
For tools like `get_measurements` with multiple types, this reduces total latency by roughly 15-20% compared to a strictly sequential "Wait-for-Finish" approach.

## 🔒 Security & Sanitization

Security is a primary concern for MCP servers that interact with external APIs.

- **Zod Validation**: Every incoming tool call is validated against a strict Zod schema in `src/server.ts`.
- **Error Sanitization**: We use `sanitizeErrorMessage` and `getSafeErrorMessage` to ensure that API error details (like internal paths or full stack traces) never leak into the LLM's context.
- **Audit Logging**: All tool and resource accesses are logged for compliance and security monitoring.

## 🧪 Testing Strategy

The project uses [Jest](https://jestjs.io/) for both unit and performance testing.
- **Unit Tests**: Mock Axios to verify client logic, encoding, and error handling.
- **Performance Tests**: Verify that the throttling logic correctly queues requests and measures the resulting latency.
