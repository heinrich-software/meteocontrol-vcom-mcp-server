export type LogLevel = "debug" | "info" | "warn" | "error";

interface LoggerOptions {
  level: LogLevel;
  enableAudit: boolean;
}

interface LogEntry {
  timestamp: string;
  level: LogLevel;
  message: string;
  context?: string;
  data?: Record<string, unknown>;
}

interface AuditEntry {
  timestamp: string;
  type: "TOOL_CALL" | "RESOURCE_ACCESS" | "API_ERROR" | "SECURITY_EVENT";
  tool?: string;
  resource?: string;
  params?: Record<string, unknown>;
  status: "started" | "success" | "error";
  duration?: number;
  error?: string;
}

const LOG_LEVELS: Record<LogLevel, number> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3
};

/**
 * Structured JSON logger that outputs to stderr.
 * Never outputs to stdout to preserve MCP JSON-RPC protocol.
 */
export class Logger {
  private level: LogLevel;
  private enableAudit: boolean;

  constructor(options: LoggerOptions) {
    this.level = options.level;
    this.enableAudit = options.enableAudit;
  }

  private shouldLog(level: LogLevel): boolean {
    return LOG_LEVELS[level] >= LOG_LEVELS[this.level];
  }

  private formatEntry(entry: LogEntry | AuditEntry): string {
    return JSON.stringify(entry);
  }

  private log(
    level: LogLevel,
    message: string,
    context?: string,
    data?: Record<string, unknown>
  ): void {
    if (!this.shouldLog(level)) return;

    const entry: LogEntry = {
      timestamp: new Date().toISOString(),
      level,
      message,
      ...(context && { context }),
      ...(data && { data })
    };

    console.error(this.formatEntry(entry));
  }

  debug(message: string, context?: string, data?: Record<string, unknown>): void {
    this.log("debug", message, context, data);
  }

  info(message: string, context?: string, data?: Record<string, unknown>): void {
    this.log("info", message, context, data);
  }

  warn(message: string, context?: string, data?: Record<string, unknown>): void {
    this.log("warn", message, context, data);
  }

  error(message: string, context?: string, data?: Record<string, unknown>): void {
    this.log("error", message, context, data);
  }

  /**
   * Audit log for tracking tool usage and security events.
   * Always logs regardless of log level when audit is enabled.
   */
  audit(entry: Omit<AuditEntry, "timestamp">): void {
    if (!this.enableAudit) return;

    const auditEntry: AuditEntry = {
      timestamp: new Date().toISOString(),
      ...entry
    };

    console.error(this.formatEntry(auditEntry));
  }

  /**
   * Create a timer for measuring operation duration.
   */
  startTimer(): () => number {
    const start = Date.now();
    return () => Date.now() - start;
  }
}

/**
 * Sanitizes error messages to prevent information disclosure.
 * Returns a safe, user-friendly error message.
 */
export function sanitizeErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    // Filter out potentially sensitive information
    const message = error.message;

    // Remove local file paths but keep URLs
    const sanitized = message.replace(
      /(?<!https?):?\/?\/(?:Users|home|var|tmp|etc|usr|bin|lib|opt|root|sbin|srv)\/[^\s)]+/gi,
      "[path]"
    );

    // Remove stack traces
    const withoutStack = sanitized.split("\n")[0];

    // Limit length
    if (withoutStack.length > 200) {
      return withoutStack.substring(0, 200) + "...";
    }

    return withoutStack;
  }

  return "An unexpected error occurred";
}

/**
 * Whitelist of allowed API error messages that can be passed through.
 */
const ALLOWED_API_MESSAGES: Record<number, string> = {
  400: "Bad request - please check your parameters",
  401: "Authentication failed - please check your API key",
  403: "Access denied - this feature may not be enabled for your API key",
  404: "Resource not found - please check the IDs provided",
  429: "Rate limit exceeded - please try again later",
  500: "Server error - please try again later",
  502: "Service temporarily unavailable",
  503: "Service temporarily unavailable",
  504: "Request timeout - please try again"
};

/**
 * Gets a safe error message based on HTTP status code.
 */
export function getSafeErrorMessage(statusCode: number, context: string): string {
  const baseMessage = ALLOWED_API_MESSAGES[statusCode] || `API error (${statusCode})`;
  return `${baseMessage} in ${context}`;
}
