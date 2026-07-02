#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { VcomClient } from "./api/vcomClient";
import { Logger, LogLevel, sanitizeErrorMessage } from "./utils/logger";
import { createServer } from "./server";
import path from "path";
import dotenv from "dotenv";

// Load environment variables from .env file
// We calculate the path to the .env file relative to this file
// to ensure it works whether running from src/ (ts-node) or dist/ (node)
const envPath = path.resolve(__dirname, "../.env");
dotenv.config({ path: envPath });

// Initialize logger
const logger = new Logger({
  level: (process.env.LOG_LEVEL as LogLevel) || "info",
  enableAudit: process.env.ENABLE_AUDIT_LOG !== "false"
});

const apiKey = process.env.METEOCONTROL_API_KEY ?? "dummy-key";
const username = process.env.METEOCONTROL_USERNAME ?? "dummy-user";
const password = process.env.METEOCONTROL_PASSWORD ?? "dummy-password";

const vcomClient = new VcomClient(apiKey, { username, password });

// Log missing API key on startup but don't exit
if (!process.env.METEOCONTROL_API_KEY) {
  logger.warn(
    "METEOCONTROL_API_KEY is missing. Server will start but tools will report this error.",
    "startup",
    {
      envPath
    }
  );
}

const server = createServer(vcomClient, logger);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);

  logger.info("MeteoControl MCP Server started", "main", {
    version: "1.3.0",
    transport: "stdio"
  });
}

main().catch((error) => {
  logger.error("Fatal error during startup", "main", {
    error: sanitizeErrorMessage(error)
  });
  process.exit(1);
});
