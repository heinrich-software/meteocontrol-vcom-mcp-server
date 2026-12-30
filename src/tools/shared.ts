import { VcomClient } from "../api/vcomClient";
import { Logger, getSafeErrorMessage, sanitizeErrorMessage } from "../utils/logger";
import { HttpError, QuotaExhaustedError, isResponseTooLarge } from "../api/HttpSession";
import { isAbortError } from "../api/abort";
import { isValidRange, spanError } from "../validation";

export const READ_ONLY_ANNOTATIONS = { readOnlyHint: true, openWorldHint: true } as const;
export const LOCAL_ANNOTATIONS = { readOnlyHint: true, openWorldHint: false } as const;

const SENSITIVE_KEY_PATTERN = /key|secret|password|token|auth|credential|cookie/i;
const MAX_AUDIT_STRING_LENGTH = 100;
const MAX_AUDIT_ARRAY_ITEMS = 20;
const MAX_AUDIT_DEPTH = 3;

export type ToolErrorResult = {
  isError: boolean;
  content: { type: "text"; text: string }[];
};

export interface MappedApiError {
  message: string;
  statusCode?: number;
}

export function errorResult(text: string): ToolErrorResult {
  return { isError: true, content: [{ type: "text" as const, text }] };
}

export function spanErrorResult(
  from: string,
  to: string,
  limit: Parameters<typeof spanError>[2],
  resolution: string,
  canCoarsen = true
): ToolErrorResult | null {
  const message = spanError(from, to, limit, resolution, canCoarsen);
  return message ? errorResult(message) : null;
}

export function mapApiError(error: unknown): MappedApiError {
  if (isAbortError(error)) {
    return { message: "Request cancelled." };
  }
  if (error instanceof QuotaExhaustedError) {
    const resetHint = error.resetAt
      ? `It resets at ${error.resetAt}.`
      : "It resets at the start of the next quota day.";
    return { statusCode: 429, message: `Daily API quota exhausted. ${resetHint}` };
  }
  if (isResponseTooLarge(error)) {
    return {
      message:
        "Response exceeded the size limit. Please narrow the date range or request fewer measurement types."
    };
  }
  if (error instanceof HttpError) {
    if (error.status !== undefined) {
      return { statusCode: error.status, message: getSafeErrorMessage(error.status) };
    }
    if (error.isNetworkError) {
      return { message: "Network error: No response received from MeteoControl API." };
    }
    return { message: sanitizeErrorMessage(error) };
  }
  if (error && typeof error === "object" && "response" in error) {
    const httpLikeError = error as {
      response?: { status: number };
      request?: unknown;
      message?: string;
    };
    if (httpLikeError.response) {
      const statusCode = httpLikeError.response.status;
      return { statusCode, message: getSafeErrorMessage(statusCode) };
    }
    if (httpLikeError.request) {
      return { message: "Network error: No response received from MeteoControl API." };
    }
    if (httpLikeError.message) {
      return { message: sanitizeErrorMessage(error) };
    }
  }
  if (error instanceof Error) {
    return { message: sanitizeErrorMessage(error) };
  }
  return { message: "An unexpected error occurred." };
}

function sanitizeAuditValue(value: unknown, depth: number): unknown {
  if (typeof value === "string") {
    return value.length > MAX_AUDIT_STRING_LENGTH
      ? value.substring(0, MAX_AUDIT_STRING_LENGTH) + "..."
      : value;
  }
  if (Array.isArray(value)) {
    if (depth >= MAX_AUDIT_DEPTH) return `[Array(${value.length})]`;
    const items = value
      .slice(0, MAX_AUDIT_ARRAY_ITEMS)
      .map((item) => sanitizeAuditValue(item, depth + 1));
    if (value.length > MAX_AUDIT_ARRAY_ITEMS) {
      items.push(`[...${value.length - MAX_AUDIT_ARRAY_ITEMS} more]`);
    }
    return items;
  }
  if (value && typeof value === "object") {
    if (depth >= MAX_AUDIT_DEPTH) return "[Object]";
    const sanitized: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      sanitized[key] = SENSITIVE_KEY_PATTERN.test(key)
        ? "[REDACTED]"
        : sanitizeAuditValue(entry, depth + 1);
    }
    return sanitized;
  }
  return value;
}

function isErrorResult(result: unknown): boolean {
  return Boolean(result && typeof result === "object" && (result as { isError?: unknown }).isError);
}

export interface ToolContext {
  client: VcomClient;
  logger: Logger;
  ensureCredentials: () => ToolErrorResult | null;
  handleApiError: (error: unknown, context: string, toolName?: string) => ToolErrorResult;
  withAuditLog: <T>(
    toolName: string,
    params: Record<string, unknown>,
    handler: () => Promise<T>
  ) => Promise<T>;
  rangeError: (
    fromName: string,
    toName: string,
    from?: string,
    to?: string
  ) => ToolErrorResult | null;
}

export function createToolContext(
  client: VcomClient,
  logger: Logger,
  missingCredentials?: readonly string[]
): ToolContext {
  function ensureCredentials() {
    const missingVars =
      missingCredentials !== undefined
        ? [...missingCredentials]
        : [
            ...(!process.env.METEOCONTROL_API_KEY ? ["METEOCONTROL_API_KEY"] : []),
            ...(!process.env.METEOCONTROL_USERNAME ? ["METEOCONTROL_USERNAME"] : []),
            ...(!process.env.METEOCONTROL_PASSWORD ? ["METEOCONTROL_PASSWORD"] : [])
          ];

    if (missingVars.length > 0) {
      const errorMsg = [
        `Missing required environment variables: ${missingVars.join(", ")}.`,
        "The server tried to load environment variables from a .env file.",
        "Please ensure this file exists and contains the required credentials.",
        "Alternatively, provide them via the 'env' object in your MCP configuration.",
        "Restart the MCP server after changing credentials."
      ].join("\n");

      return errorResult(errorMsg);
    }
    return null;
  }

  function handleApiError(error: unknown, context: string, toolName?: string) {
    const { message, statusCode } = mapApiError(error);

    logger.error("API Error", context, {
      statusCode,
      message: sanitizeErrorMessage(error),
      tool: toolName
    });

    logger.audit({
      type: "API_ERROR",
      tool: toolName,
      status: "error",
      error: message
    });

    return errorResult(`Error in ${context}: ${message}`);
  }

  function rangeError(fromName: string, toName: string, from?: string, to?: string) {
    if (isValidRange(from, to)) return null;
    return errorResult(`Invalid range: ${fromName} must not be after ${toName}.`);
  }

  function sanitizeParams(params: Record<string, unknown>): Record<string, unknown> {
    return sanitizeAuditValue(params, 0) as Record<string, unknown>;
  }

  function withAuditLog<T>(
    toolName: string,
    params: Record<string, unknown>,
    handler: () => Promise<T>
  ): Promise<T> {
    const timer = logger.startTimer();

    logger.audit({
      type: "TOOL_CALL",
      tool: toolName,
      params: sanitizeParams(params),
      status: "started"
    });

    return handler()
      .then((result) => {
        logger.audit({
          type: "TOOL_CALL",
          tool: toolName,
          status: isErrorResult(result) ? "error" : "success",
          duration: timer()
        });
        return result;
      })
      .catch((error) => {
        logger.audit({
          type: "TOOL_CALL",
          tool: toolName,
          status: "error",
          duration: timer(),
          error: sanitizeErrorMessage(error)
        });
        throw error;
      });
  }

  return { client, logger, ensureCredentials, handleApiError, withAuditLog, rangeError };
}
