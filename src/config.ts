import type { LogLevel } from "./utils/logger";

export interface AppConfig {
  apiKey?: string;
  username?: string;
  password?: string;
  logLevel: LogLevel;
  enableAudit: boolean;
  enableWriteTools: boolean;
  minIntervalMs: number;
  cacheEnabled: boolean;
  clientId?: string;
  clientSecret?: string;
  missing: string[];
  warnings: string[];
}

const LOG_LEVELS: readonly LogLevel[] = ["debug", "info", "warn", "error"];
const DEFAULT_MIN_INTERVAL_MS = 2000;
const MAX_MIN_INTERVAL_MS = 60000;

function nonEmpty(value: string | undefined): string | undefined {
  return value === undefined || value === "" ? undefined : value;
}

function parseLogLevel(value: string | undefined): LogLevel {
  return LOG_LEVELS.find((level) => level === value) ?? "info";
}

function parseMinInterval(value: string | undefined): number | undefined {
  if (value === undefined || !/^\d+$/.test(value)) return undefined;
  const parsed = Number(value);
  return parsed <= MAX_MIN_INTERVAL_MS ? parsed : undefined;
}

function collectWarnings(env: NodeJS.ProcessEnv): string[] {
  const warnings: string[] = [];
  const logLevel = nonEmpty(env.LOG_LEVEL);
  if (logLevel !== undefined && !LOG_LEVELS.some((level) => level === logLevel)) {
    warnings.push(`LOG_LEVEL is not one of ${LOG_LEVELS.join(", ")}. Falling back to "info".`);
  }
  const auditLog = nonEmpty(env.ENABLE_AUDIT_LOG);
  if (auditLog !== undefined && auditLog !== "true" && auditLog !== "false") {
    warnings.push(
      'ENABLE_AUDIT_LOG must be exactly "true" or "false". Audit logging stays enabled.'
    );
  }
  const writeTools = nonEmpty(env.METEOCONTROL_ENABLE_WRITE_TOOLS);
  if (writeTools !== undefined && writeTools !== "true" && writeTools !== "false") {
    warnings.push(
      'METEOCONTROL_ENABLE_WRITE_TOOLS must be exactly "true" or "false". Write tools stay disabled.'
    );
  }
  const minInterval = nonEmpty(env.METEOCONTROL_MIN_INTERVAL_MS);
  if (minInterval !== undefined && parseMinInterval(minInterval) === undefined) {
    warnings.push(
      `METEOCONTROL_MIN_INTERVAL_MS must be an integer between 0 and ${MAX_MIN_INTERVAL_MS}. Using ${DEFAULT_MIN_INTERVAL_MS}.`
    );
  }
  const cache = nonEmpty(env.METEOCONTROL_CACHE);
  if (cache !== undefined && cache !== "true" && cache !== "false") {
    warnings.push('METEOCONTROL_CACHE must be exactly "true" or "false". Cache stays enabled.');
  }
  return warnings;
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
    minIntervalMs:
      parseMinInterval(nonEmpty(env.METEOCONTROL_MIN_INTERVAL_MS)) ?? DEFAULT_MIN_INTERVAL_MS,
    cacheEnabled: env.METEOCONTROL_CACHE !== "false",
    clientId: nonEmpty(env.METEOCONTROL_CLIENT_ID),
    clientSecret: nonEmpty(env.METEOCONTROL_CLIENT_SECRET),
    missing,
    warnings: collectWarnings(env)
  };
}
