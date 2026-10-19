import { McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { VcomClient } from "./api/vcomClient";
import { Logger, getSafeErrorMessage, sanitizeErrorMessage } from "./utils/logger";
import { jsonResult, resourceContent } from "./toolResult";
import { isResponseTooLarge } from "./api/HttpSession";
import { VERSION } from "./version";
import {
  dateSchema,
  hoursIntoFutureSchema,
  idSchema,
  isValidRange,
  limitSchema,
  prioritySchema,
  resolutionSchema,
  systemKeySchema,
  ticketDescriptionSchema,
  ticketStatusSchema,
  ticketTitleSchema
} from "./validation";

const READ_ONLY_ANNOTATIONS = { readOnlyHint: true, openWorldHint: true } as const;
const LOCAL_READ_ONLY_ANNOTATIONS = { readOnlyHint: true, openWorldHint: false } as const;
const WRITE_CREATE_ANNOTATIONS = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: true
} as const;
const WRITE_UPDATE_ANNOTATIONS = {
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: true,
  openWorldHint: true
} as const;

export interface ServerOptions {
  enableWriteTools: boolean;
}

/**
 * Creates and configures the MCP server, registering all tools and resources
 * against the given VcomClient and Logger instances.
 *
 * @param options.enableWriteTools When true, the ticket write tools
 *   (`create_ticket`, `update_ticket`) are registered. Defaults to false.
 */
export function createServer(
  client: VcomClient,
  logger: Logger,
  options: ServerOptions = { enableWriteTools: false }
): McpServer {
  const server = new McpServer({
    name: "meteocontrol-vcom",
    version: VERSION
  });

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

    if (isResponseTooLarge(error)) {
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

  // Tool: get_systems
  server.registerTool(
    "get_systems",
    {
      title: "List systems",
      description: "Get a list of all systems the configured VCOM user can access.",
      inputSchema: {},
      annotations: READ_ONLY_ANNOTATIONS
    },
    async () => {
      const configError = ensureCredentials();
      if (configError) return configError;

      return withAuditLog("get_systems", {}, async () => {
        try {
          const systems = await client.getSystems();
          return jsonResult(systems);
        } catch (error) {
          return handleApiError(error, "get_systems", "get_systems");
        }
      });
    }
  );

  // Tool: get_system_details
  server.registerTool(
    "get_system_details",
    {
      title: "Get system details",
      description: "Get detailed information for a specific system.",
      inputSchema: {
        systemKey: systemKeySchema
      },
      annotations: READ_ONLY_ANNOTATIONS
    },
    async ({ systemKey }) => {
      const configError = ensureCredentials();
      if (configError) return configError;

      return withAuditLog("get_system_details", { systemKey }, async () => {
        try {
          const details = await client.getSystemDetails({ systemKey });
          return jsonResult(details);
        } catch (error) {
          return handleApiError(error, "get_system_details", "get_system_details");
        }
      });
    }
  );

  // Tool: get_measurements
  server.registerTool(
    "get_measurements",
    {
      title: "Get measurements",
      description:
        "Retrieve measurements for a specific system and time range. Values may be null when VCOM reports no numeric value.",
      inputSchema: {
        systemKey: systemKeySchema,
        startDate: dateSchema.describe("Start date in YYYY-MM-DD or ISO 8601 format."),
        endDate: dateSchema.describe("End date in YYYY-MM-DD or ISO 8601 format."),
        measurementType: z
          .array(z.string().min(1).max(50))
          .min(1)
          .max(20)
          .describe("List of measurement IDs to retrieve (e.g., '1_1_1'). Max 20 types.")
      },
      annotations: READ_ONLY_ANNOTATIONS
    },
    async ({ systemKey, startDate, endDate, measurementType }) => {
      const configError = ensureCredentials();
      if (configError) return configError;
      const invalidRange = rangeError("startDate", "endDate", startDate, endDate);
      if (invalidRange) return invalidRange;

      return withAuditLog(
        "get_measurements",
        { systemKey, startDate, endDate, measurementType },
        async () => {
          try {
            const measurements = await client.getMeasurements({
              systemKey,
              startDate,
              endDate,
              measurementType
            });
            return jsonResult(measurements);
          } catch (error) {
            return handleApiError(error, "get_measurements", "get_measurements");
          }
        }
      );
    }
  );

  // Tool: get_tickets
  server.registerTool(
    "get_tickets",
    {
      title: "List tickets",
      description: "List support tickets for a specific system or general.",
      inputSchema: {
        systemKey: systemKeySchema.optional(),
        status: ticketStatusSchema,
        limit: limitSchema
      },
      annotations: READ_ONLY_ANNOTATIONS
    },
    async ({ systemKey, status, limit }) => {
      const configError = ensureCredentials();
      if (configError) return configError;

      return withAuditLog("get_tickets", { systemKey, status, limit }, async () => {
        try {
          const tickets = await client.getTickets({ systemKey, status, limit });
          return jsonResult(tickets);
        } catch (error) {
          return handleApiError(error, "get_tickets", "get_tickets");
        }
      });
    }
  );

  if (options.enableWriteTools) {
    // Tool: create_ticket
    server.registerTool(
      "create_ticket",
      {
        title: "Create ticket",
        description: "Writes to VCOM: create a new support ticket.",
        inputSchema: {
          systemKey: systemKeySchema,
          title: ticketTitleSchema,
          description: ticketDescriptionSchema,
          priority: prioritySchema
        },
        annotations: WRITE_CREATE_ANNOTATIONS
      },
      async ({ systemKey, title, description, priority }) => {
        const configError = ensureCredentials();
        if (configError) return configError;

        return withAuditLog(
          "create_ticket",
          { systemKey, title: title.substring(0, 50) },
          async () => {
            try {
              const result = await client.createTicket({ systemKey, title, description, priority });
              return jsonResult(result);
            } catch (error) {
              return handleApiError(error, "create_ticket", "create_ticket");
            }
          }
        );
      }
    );

    // Tool: update_ticket
    server.registerTool(
      "update_ticket",
      {
        title: "Update ticket",
        description: "Writes to VCOM: update an existing support ticket.",
        inputSchema: {
          ticketId: idSchema(100).describe("The ID of the ticket to update."),
          status: ticketStatusSchema,
          title: z.string().min(1).max(255).optional().describe("New title (1-255 characters)."),
          description: z
            .string()
            .min(1)
            .max(5000)
            .optional()
            .describe("New description (1-5000 characters).")
        },
        annotations: WRITE_UPDATE_ANNOTATIONS
      },
      async ({ ticketId, status, title, description }) => {
        const configError = ensureCredentials();
        if (configError) return configError;

        return withAuditLog("update_ticket", { ticketId, status }, async () => {
          try {
            const result = await client.updateTicket({ ticketId, status, title, description });
            return jsonResult(result);
          } catch (error) {
            return handleApiError(error, "update_ticket", "update_ticket");
          }
        });
      }
    );
  }

  // Tool: get_abbreviations
  server.registerTool(
    "get_abbreviations",
    {
      title: "List measurement abbreviations",
      description: "List available measurement abbreviations/types.",
      inputSchema: {},
      annotations: READ_ONLY_ANNOTATIONS
    },
    async () => {
      const configError = ensureCredentials();
      if (configError) return configError;

      return withAuditLog("get_abbreviations", {}, async () => {
        try {
          const abbreviations = await client.getAbbreviations();
          return jsonResult(abbreviations);
        } catch (error) {
          return handleApiError(error, "get_abbreviations", "get_abbreviations");
        }
      });
    }
  );

  // Tool: get_virtual_meters
  server.registerTool(
    "get_virtual_meters",
    {
      title: "List virtual meters",
      description: "Get virtual meters for a system.",
      inputSchema: {
        systemKey: systemKeySchema
      },
      annotations: READ_ONLY_ANNOTATIONS
    },
    async ({ systemKey }) => {
      const configError = ensureCredentials();
      if (configError) return configError;

      return withAuditLog("get_virtual_meters", { systemKey }, async () => {
        try {
          const meters = await client.getVirtualMeters(systemKey);
          return jsonResult(meters);
        } catch (error) {
          return handleApiError(error, "get_virtual_meters", "get_virtual_meters");
        }
      });
    }
  );

  // Tool: get_technical_data
  server.registerTool(
    "get_technical_data",
    {
      title: "Get technical data",
      description: "Get technical metadata for a system (serial numbers, labels, hardware info).",
      inputSchema: {
        systemKey: systemKeySchema
      },
      annotations: READ_ONLY_ANNOTATIONS
    },
    async ({ systemKey }) => {
      const configError = ensureCredentials();
      if (configError) return configError;

      return withAuditLog("get_technical_data", { systemKey }, async () => {
        try {
          const data = await client.getTechnicalData(systemKey);
          return jsonResult(data);
        } catch (error) {
          return handleApiError(error, "get_technical_data", "get_technical_data");
        }
      });
    }
  );

  // Tool: get_last_data_input
  server.registerTool(
    "get_last_data_input",
    {
      title: "Get last data input",
      description: "Check when the last data was received for a system.",
      inputSchema: {
        systemKey: systemKeySchema
      },
      annotations: READ_ONLY_ANNOTATIONS
    },
    async ({ systemKey }) => {
      const configError = ensureCredentials();
      if (configError) return configError;

      return withAuditLog("get_last_data_input", { systemKey }, async () => {
        try {
          const data = await client.getLastDataInput(systemKey);
          return jsonResult(data);
        } catch (error) {
          return handleApiError(error, "get_last_data_input", "get_last_data_input");
        }
      });
    }
  );

  // Tool: get_bulk_measurements
  server.registerTool(
    "get_bulk_measurements",
    {
      title: "Get bulk measurements",
      description: "Retrieve bulk measurements for a system and time range.",
      inputSchema: {
        systemKey: systemKeySchema,
        from: dateSchema.describe("Start date/time in YYYY-MM-DD or ISO 8601 format."),
        to: dateSchema.describe("End date/time in YYYY-MM-DD or ISO 8601 format.")
      },
      annotations: READ_ONLY_ANNOTATIONS
    },
    async ({ systemKey, from, to }) => {
      const configError = ensureCredentials();
      if (configError) return configError;
      const invalidRange = rangeError("from", "to", from, to);
      if (invalidRange) return invalidRange;

      return withAuditLog("get_bulk_measurements", { systemKey, from, to }, async () => {
        try {
          const data = await client.getBulkMeasurements({ systemKey, from, to });
          return jsonResult(data);
        } catch (error) {
          return handleApiError(error, "get_bulk_measurements", "get_bulk_measurements");
        }
      });
    }
  );

  // Tool: get_forecast
  server.registerTool(
    "get_forecast",
    {
      title: "Get yield forecast",
      description: "Get yield forecast for a system.",
      inputSchema: {
        systemKey: systemKeySchema,
        hoursIntoFuture: hoursIntoFutureSchema
      },
      annotations: READ_ONLY_ANNOTATIONS
    },
    async ({ systemKey, hoursIntoFuture }) => {
      const configError = ensureCredentials();
      if (configError) return configError;

      return withAuditLog("get_forecast", { systemKey, hoursIntoFuture }, async () => {
        try {
          const data = await client.getForecastForecast({
            systemKey,
            hours_into_future: hoursIntoFuture
          });
          return jsonResult(data);
        } catch (error) {
          return handleApiError(error, "get_forecast", "get_forecast");
        }
      });
    }
  );

  // Tool: get_satellite_irradiance
  server.registerTool(
    "get_satellite_irradiance",
    {
      title: "Get satellite irradiance",
      description:
        "Get satellite-based irradiance data for a system. Useful for performance analysis.",
      inputSchema: {
        systemKey: systemKeySchema,
        from: dateSchema.describe("Start date/time in YYYY-MM-DD or ISO 8601 format."),
        to: dateSchema.describe("End date/time in YYYY-MM-DD or ISO 8601 format."),
        resolution: resolutionSchema
      },
      annotations: READ_ONLY_ANNOTATIONS
    },
    async ({ systemKey, from, to, resolution }) => {
      const configError = ensureCredentials();
      if (configError) return configError;
      const invalidRange = rangeError("from", "to", from, to);
      if (invalidRange) return invalidRange;

      return withAuditLog(
        "get_satellite_irradiance",
        { systemKey, from, to, resolution },
        async () => {
          try {
            const data = await client.getSatelliteIrradiance({ systemKey, from, to, resolution });
            return jsonResult(data);
          } catch (error) {
            return handleApiError(error, "get_satellite_irradiance", "get_satellite_irradiance");
          }
        }
      );
    }
  );

  // Tool: get_virtual_meter_readings
  server.registerTool(
    "get_virtual_meter_readings",
    {
      title: "Get virtual meter readings",
      description: "Get readings for a specific virtual meter.",
      inputSchema: {
        systemKey: systemKeySchema,
        deviceId: idSchema(100).describe("The ID of the virtual meter."),
        from: dateSchema
          .optional()
          .describe("Optional start date in YYYY-MM-DD or ISO 8601 format."),
        to: dateSchema.optional().describe("Optional end date in YYYY-MM-DD or ISO 8601 format."),
        type: z.enum(["all", "auto", "manual"]).optional().describe("Filter by reading type.")
      },
      annotations: READ_ONLY_ANNOTATIONS
    },
    async ({ systemKey, deviceId, from, to, type }) => {
      const configError = ensureCredentials();
      if (configError) return configError;
      const invalidRange = rangeError("from", "to", from, to);
      if (invalidRange) return invalidRange;

      return withAuditLog(
        "get_virtual_meter_readings",
        { systemKey, deviceId, from, to, type },
        async () => {
          try {
            const data = await client.getVirtualMeterReadings({
              systemKey,
              deviceId,
              from,
              to,
              type
            });
            return jsonResult(data);
          } catch (error) {
            return handleApiError(
              error,
              "get_virtual_meter_readings",
              "get_virtual_meter_readings"
            );
          }
        }
      );
    }
  );

  // Tool: get_current_time
  server.registerTool(
    "get_current_time",
    {
      title: "Get current UTC time",
      description:
        "Returns the current UTC time. Use this to calculate start and end dates when the user asks for relative time ranges (e.g., 'last 2 days').",
      inputSchema: {},
      annotations: LOCAL_READ_ONLY_ANNOTATIONS
    },
    async () => {
      return withAuditLog("get_current_time", {}, async () => {
        return {
          content: [
            {
              type: "text",
              text: `The current UTC time is: ${new Date().toISOString()}`
            }
          ]
        };
      });
    }
  );

  // Resource: vcom://systems
  server.resource("systems", "vcom://systems", async (uri: { href: string }) => {
    const configError = ensureCredentials();
    if (configError) {
      return {
        contents: [
          {
            uri: uri.href,
            text: (configError.content[0] as { text: string }).text,
            mimeType: "text/plain"
          }
        ]
      };
    }

    logger.audit({
      type: "RESOURCE_ACCESS",
      resource: "vcom://systems",
      status: "started"
    });

    const timer = logger.startTimer();

    try {
      const systems = await client.getSystems();

      logger.audit({
        type: "RESOURCE_ACCESS",
        resource: "vcom://systems",
        status: "success",
        duration: timer()
      });

      return {
        contents: [
          {
            uri: uri.href,
            ...resourceContent(systems)
          }
        ]
      };
    } catch (error) {
      logger.audit({
        type: "RESOURCE_ACCESS",
        resource: "vcom://systems",
        status: "error",
        duration: timer(),
        error: sanitizeErrorMessage(error)
      });
      throw new Error(`Failed to read systems resource: ${sanitizeErrorMessage(error)}`);
    }
  });

  // Resource: vcom://systems/{systemKey}/technical-data
  server.resource(
    "technical-data",
    new ResourceTemplate("vcom://systems/{systemKey}/technical-data", { list: undefined }),
    async (uri: URL, variables: Record<string, string | string[]>) => {
      const configError = ensureCredentials();
      if (configError) {
        return {
          contents: [
            {
              uri: uri.href,
              text: (configError.content[0] as { text: string }).text,
              mimeType: "text/plain"
            }
          ]
        };
      }

      const parsedKey = systemKeySchema.safeParse(variables.systemKey);
      if (!parsedKey.success) {
        throw new Error(
          "Invalid systemKey: must be 1-100 characters of letters, digits, '.', '_' or '-'."
        );
      }
      const systemKey = parsedKey.data;
      const resourceUri = `vcom://systems/${systemKey}/technical-data`;

      logger.audit({
        type: "RESOURCE_ACCESS",
        resource: resourceUri,
        params: { systemKey: "[REDACTED]" },
        status: "started"
      });

      const timer = logger.startTimer();

      try {
        const data = await client.getTechnicalData(systemKey);

        logger.audit({
          type: "RESOURCE_ACCESS",
          resource: resourceUri,
          status: "success",
          duration: timer()
        });

        return {
          contents: [
            {
              uri: uri.href,
              ...resourceContent(data)
            }
          ]
        };
      } catch (error) {
        logger.audit({
          type: "RESOURCE_ACCESS",
          resource: resourceUri,
          status: "error",
          duration: timer(),
          error: sanitizeErrorMessage(error)
        });
        throw new Error(`Failed to read technical data resource: ${sanitizeErrorMessage(error)}`);
      }
    }
  );

  return server;
}
