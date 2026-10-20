import { VcomClient } from "../api/vcomClient";
import { Logger, getSafeErrorMessage, sanitizeErrorMessage } from "../utils/logger";
import { QuotaExhaustedError, isResponseTooLarge } from "../api/HttpSession";
import { isAbortError } from "../api/abort";
import { isValidRange, spanError } from "../validation";

export const READ_ONLY_ANNOTATIONS = { readOnlyHint: true, openWorldHint: true } as const;
export const LOCAL_ANNOTATIONS = { readOnlyHint: true, openWorldHint: false } as const;

export type ToolErrorResult = {
  isError: boolean;
  content: { type: "text"; text: string }[];
};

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

/**
 * Builds the shared helpers (credential check, error mapping, audit logging)
 * that every tool and resource handler uses.
 */
export function createToolContext(client: VcomClient, logger: Logger): ToolContext {
  /**
   * Checks if the API credentials are configured.
   * If not, returns a descriptive error message for the LLM.
   */
  function ensureCredentials() {
    const apiKey = process.env.METEOCONTROL_API_KEY;
    const username = process.env.METEOCONTROL_USERNAME;
    const password = process.env.METEOCONTROL_PASSWORD;

    if (!apiKey || !username || !password) {
      const missingVars = [];
      if (!apiKey) missingVars.push("METEOCONTROL_API_KEY");
      if (!username) missingVars.push("METEOCONTROL_USERNAME");
      if (!password) missingVars.push("METEOCONTROL_PASSWORD");

      const errorMsg = [
        `Missing required environment variables: ${missingVars.join(", ")}.`,
        "The server tried to load environment variables from a .env file.",
        "Please ensure this file exists and contains the required credentials.",
        "Alternatively, provide them via the 'env' object in your MCP configuration.",
        "Restart the MCP server after changing credentials."
      ].join("\n");

      return {
        isError: true,
        content: [
          {
            type: "text" as const,
            text: errorMsg
          }
        ]
      };
    }
    return null;
  }

  /**
   * Formats API errors into user-friendly messages for the LLM.
   * Uses sanitized error messages to prevent information disclosure.
   * Specifically handles 403 (Forbidden) and 404 (Not Found) to explain
   * that a feature might not be enabled for the user's API key.
   */
  function handleApiError(error: unknown, context: string, toolName?: string) {
    const timer = logger.startTimer();
    let message = "An unexpected error occurred.";
    let statusCode: number | undefined;

    if (isAbortError(error)) {
      message = `Request cancelled in ${context}.`;
    } else if (error instanceof QuotaExhaustedError) {
      statusCode = 429;
      const resetHint = error.resetAt
        ? `It resets at ${error.resetAt}.`
        : "It resets at the start of the next quota day.";
      message = `Daily API quota exhausted in ${context}. ${resetHint}`;
    } else if (isResponseTooLarge(error)) {
      message = `Response exceeded the size limit in ${context}. Please narrow the date range or request fewer measurement types.`;
    } else if (error && typeof error === "object" && "response" in error) {
      const axiosError = error as {
        response?: { status: number; data?: { message?: string } };
        request?: unknown;
        message?: string;
      };

      if (axiosError.response) {
        statusCode = axiosError.response.status;
        // Use whitelisted error messages only - never pass through raw API messages
        message = getSafeErrorMessage(statusCode, context);
      } else if (axiosError.request) {
        message = `Network error: No response received from MeteoControl API in ${context}.`;
      } else if (axiosError.message) {
        message = sanitizeErrorMessage(error);
      }
    } else if (error instanceof Error) {
      message = sanitizeErrorMessage(error);
    }

    // Structured error logging
    logger.error("API Error", context, {
      statusCode,
      message: sanitizeErrorMessage(error),
      tool: toolName
    });

    // Audit log for security tracking
    logger.audit({
      type: "API_ERROR",
      tool: toolName,
      status: "error",
      duration: timer(),
      error: message
    });

    return {
      isError: true,
      content: [
        {
          type: "text" as const,
          text: `Error in ${context}: ${message}`
        }
      ]
    };
  }

  /**
   * Returns an MCP tool error if `from` is after `to`, otherwise null.
   */
  function rangeError(fromName: string, toName: string, from?: string, to?: string) {
    if (isValidRange(from, to)) return null;
    return {
      isError: true,
      content: [
        {
          type: "text" as const,
          text: `Invalid range: ${fromName} must not be after ${toName}.`
        }
      ]
    };
  }

  /**
   * Sanitizes parameters for audit logging (removes sensitive data).
   */
  function sanitizeParams(params: Record<string, unknown>): Record<string, unknown> {
    const sanitized: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(params)) {
      // Don't log potentially sensitive values
      if (key.toLowerCase().includes("key") || key.toLowerCase().includes("secret")) {
        sanitized[key] = "[REDACTED]";
      } else if (typeof value === "string" && value.length > 100) {
        sanitized[key] = value.substring(0, 100) + "...";
      } else {
        sanitized[key] = value;
      }
    }
    return sanitized;
  }

  /**
   * Wraps a tool handler with audit logging.
   */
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
          status: "success",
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
