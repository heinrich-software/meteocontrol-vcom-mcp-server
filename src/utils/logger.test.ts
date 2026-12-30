import { Logger, sanitizeErrorCause, sanitizeErrorMessage, getSafeErrorMessage } from "./logger";

describe("Logger", () => {
  let consoleErrorSpy: jest.SpyInstance;

  beforeEach(() => {
    consoleErrorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    consoleErrorSpy.mockRestore();
  });

  describe("Log Levels", () => {
    it("should log messages at or above the configured level", () => {
      const logger = new Logger({ level: "warn", enableAudit: false });

      logger.debug("debug message");
      logger.info("info message");
      logger.warn("warn message");
      logger.error("error message");

      expect(consoleErrorSpy).toHaveBeenCalledTimes(2);
    });

    it("should log all messages when level is debug", () => {
      const logger = new Logger({ level: "debug", enableAudit: false });

      logger.debug("debug message");
      logger.info("info message");
      logger.warn("warn message");
      logger.error("error message");

      expect(consoleErrorSpy).toHaveBeenCalledTimes(4);
    });
  });

  describe("Structured Logging", () => {
    it("should output valid JSON", () => {
      const logger = new Logger({ level: "info", enableAudit: false });

      logger.info("test message", "test-context", { key: "value" });

      expect(consoleErrorSpy).toHaveBeenCalledTimes(1);
      const output = consoleErrorSpy.mock.calls[0][0];
      const parsed = JSON.parse(output);

      expect(parsed.level).toBe("info");
      expect(parsed.message).toBe("test message");
      expect(parsed.context).toBe("test-context");
      expect(parsed.data).toEqual({ key: "value" });
      expect(parsed.timestamp).toBeDefined();
    });

    it("should include timestamp in ISO format", () => {
      const logger = new Logger({ level: "info", enableAudit: false });

      logger.info("test");

      const output = consoleErrorSpy.mock.calls[0][0];
      const parsed = JSON.parse(output);

      expect(parsed.timestamp).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
    });
  });

  describe("Audit Logging", () => {
    it("should log audit entries when enabled", () => {
      const logger = new Logger({ level: "error", enableAudit: true });

      logger.audit({
        type: "TOOL_CALL",
        tool: "get_systems",
        status: "success",
        duration: 100
      });

      expect(consoleErrorSpy).toHaveBeenCalledTimes(1);
      const output = consoleErrorSpy.mock.calls[0][0];
      const parsed = JSON.parse(output);

      expect(parsed.type).toBe("TOOL_CALL");
      expect(parsed.tool).toBe("get_systems");
      expect(parsed.status).toBe("success");
      expect(parsed.duration).toBe(100);
    });

    it("should not log audit entries when disabled", () => {
      const logger = new Logger({ level: "info", enableAudit: false });

      logger.audit({
        type: "TOOL_CALL",
        tool: "get_systems",
        status: "success"
      });

      expect(consoleErrorSpy).not.toHaveBeenCalled();
    });
  });

  describe("Timer", () => {
    it("should measure elapsed time", async () => {
      const logger = new Logger({ level: "info", enableAudit: false });
      const getElapsed = logger.startTimer();

      await new Promise((resolve) => setTimeout(resolve, 50));
      const elapsed = getElapsed();

      expect(elapsed).toBeGreaterThanOrEqual(45);
      expect(elapsed).toBeLessThan(200);
    });
  });
});

describe("sanitizeErrorMessage", () => {
  it("should return sanitized message for Error objects", () => {
    const error = new Error("Test error message");
    const result = sanitizeErrorMessage(error);

    expect(result).toBe("Test error message");
  });

  it("should remove Unix, macOS and Windows file paths from messages", () => {
    expect(sanitizeErrorMessage(new Error("Error at /Users/test/project/file.ts:123"))).toBe(
      "Error at [path]"
    );
    expect(sanitizeErrorMessage(new Error("Error at /private/var/folders/x/file"))).toBe(
      "Error at [path]"
    );
    expect(sanitizeErrorMessage(new Error("Error at C:\\Users\\admin\\app\\.env"))).toBe(
      "Error at [path]"
    );
  });

  it("should redact Bearer tokens and credential parameters", () => {
    expect(sanitizeErrorMessage(new Error("Auth failed: Bearer eyJhbGci.token.sig"))).toBe(
      "Auth failed: Bearer [REDACTED]"
    );
    expect(sanitizeErrorMessage(new Error("Bad login api_key=abc123&password=secret123"))).toBe(
      "Bad login api_key=[REDACTED]&password=[REDACTED]"
    );
  });

  it("should truncate long messages", () => {
    const longMessage = "A".repeat(300);
    const error = new Error(longMessage);
    const result = sanitizeErrorMessage(error);

    expect(result.length).toBeLessThanOrEqual(203);
    expect(result).toContain("...");
  });

  it("should handle non-Error objects", () => {
    const result = sanitizeErrorMessage("string error");
    expect(result).toBe("An unexpected error occurred");
  });

  it("should handle null and undefined", () => {
    expect(sanitizeErrorMessage(null)).toBe("An unexpected error occurred");
    expect(sanitizeErrorMessage(undefined)).toBe("An unexpected error occurred");
  });
});

describe("sanitizeErrorCause", () => {
  it("keeps only name, sanitized message, code and status without raw request data", () => {
    const rawHttpError = Object.assign(new Error("Failed Bearer secret-tok at /Users/me/app.ts"), {
      name: "HttpClientError",
      code: "ERR_BAD_REQUEST",
      response: { status: 401 },
      config: {
        headers: { "X-API-KEY": "secret-key", Authorization: "Bearer secret-tok" },
        data: "password=secret-pw"
      }
    });

    const cause = sanitizeErrorCause(rawHttpError) as Error & {
      code?: string;
      status?: number;
      config?: unknown;
    };

    expect(cause).toBeInstanceOf(Error);
    expect(cause.name).toBe("HttpClientError");
    expect(cause.message).toBe("Failed Bearer [REDACTED] at [path]");
    expect(cause.code).toBe("ERR_BAD_REQUEST");
    expect(cause.status).toBe(401);
    expect(cause.config).toBeUndefined();
    expect(JSON.stringify(cause)).not.toContain("secret");
  });

  it("returns undefined for primitives", () => {
    expect(sanitizeErrorCause("boom")).toBeUndefined();
    expect(sanitizeErrorCause(null)).toBeUndefined();
  });
});

describe("getSafeErrorMessage", () => {
  it("should return whitelisted message for 401 without context", () => {
    const result = getSafeErrorMessage(401);
    expect(result).toContain("API key and credentials");
    expect(result).not.toContain(" in ");
  });
  it("should return whitelisted message for 403", () => {
    const result = getSafeErrorMessage(403, "get_systems");
    expect(result).toContain("Access denied");
    expect(result).toContain("get_systems");
  });

  it("should return whitelisted message for 404", () => {
    const result = getSafeErrorMessage(404, "get_measurements");
    expect(result).toContain("not found");
    expect(result).toContain("get_measurements");
  });

  it("should return whitelisted message for 429", () => {
    const result = getSafeErrorMessage(429, "get_forecast");
    expect(result).toContain("Rate limit");
  });

  it("should return generic message for unknown status codes", () => {
    const result = getSafeErrorMessage(418, "test_context");
    expect(result).toContain("API error");
    expect(result).toContain("418");
    expect(result).toContain("test_context");
  });
});
