#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { VcomClient } from "./api/vcomClient";
import { Logger, sanitizeErrorMessage } from "./utils/logger";
import { loadEnvFile } from "./utils/envFile";
import { createServer } from "./server";
import { loadConfig } from "./config";
import { VERSION } from "./version";
import path from "path";

loadEnvFile(path.resolve(process.cwd(), ".env"));
loadEnvFile(path.resolve(__dirname, "../.env"));

const config = loadConfig(process.env);

const logger = new Logger({
  level: config.logLevel,
  enableAudit: config.enableAudit
});

for (const warning of config.warnings) {
  logger.warn(warning, "startup");
}

if (config.missing.length > 0) {
  logger.warn(
    `Missing required environment variables: ${config.missing.join(", ")}. Server will start but tools will report this error.`,
    "startup",
    { missing: config.missing }
  );
}

const vcomClient = new VcomClient(config.apiKey ?? "", {
  username: config.username ?? "",
  password: config.password ?? "",
  minInterval: config.minIntervalMs,
  cache: config.cacheEnabled,
  ...(config.clientId !== undefined && { clientId: config.clientId }),
  ...(config.clientSecret !== undefined && { clientSecret: config.clientSecret })
});

const server = createServer(vcomClient, logger, {
  enableWriteTools: config.enableWriteTools,
  missingCredentials: config.missing
});

async function shutdown(signal: string) {
  logger.info("Shutting down MeteoControl MCP Server", "main", { signal });
  try {
    await server.close();
  } catch (error) {
    logger.error("Error during shutdown", "main", {
      error: sanitizeErrorMessage(error)
    });
  }
  process.exit(0);
}

process.once("SIGINT", () => void shutdown("SIGINT"));
process.once("SIGTERM", () => void shutdown("SIGTERM"));

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);

  logger.info("MeteoControl MCP Server started", "main", {
    version: VERSION,
    transport: "stdio",
    writeTools: config.enableWriteTools
  });
}

main().catch((error) => {
  logger.error("Fatal error during startup", "main", {
    error: sanitizeErrorMessage(error)
  });
  process.exit(1);
});
