import type { LogLevel } from "./utils/logger";

export interface AppConfig {
  apiKey?: string;
  username?: string;
  password?: string;
  logLevel: LogLevel;
  enableAudit: boolean;
  enableWriteTools: boolean;
  missing: string[];
}

const LOG_LEVELS: readonly LogLevel[] = ["debug", "info", "warn", "error"];

function nonEmpty(value: string | undefined): string | undefined {
  return value === undefined || value === "" ? undefined : value;
}

function parseLogLevel(value: string | undefined): LogLevel {
  return LOG_LEVELS.find((level) => level === value) ?? "info";
}

export function loadConfig(env: NodeJS.ProcessEnv): AppConfig {
  const apiKey = nonEmpty(env.METEOCONTROL_API_KEY);
  const username = nonEmpty(env.METEOCONTROL_USERNAME);
  const password = nonEmpty(env.METEOCONTROL_PASSWORD);

  const missing: string[] = [];
  if (!apiKey) missing.push("METEOCONTROL_API_KEY");
  if (!username) missing.push("METEOCONTROL_USERNAME");
  if (!password) missing.push("METEOCONTROL_PASSWORD");

  return {
    apiKey,
    username,
    password,
    logLevel: parseLogLevel(env.LOG_LEVEL),
    enableAudit: env.ENABLE_AUDIT_LOG !== "false",
    enableWriteTools: env.METEOCONTROL_ENABLE_WRITE_TOOLS === "true",
    missing
  };
}
