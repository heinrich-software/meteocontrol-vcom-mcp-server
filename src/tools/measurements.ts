import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { jsonResult } from "../toolResult";
import {
  dateSchema,
  hoursIntoFutureSchema,
  resolutionSchema,
  systemKeySchema
} from "../validation";
import { READ_ONLY_ANNOTATIONS } from "./shared";
import type { ServerOptions } from "../server";
import type { ToolContext } from "./shared";

export function registerMeasurementTools(
  server: McpServer,
  ctx: ToolContext,
  _options: ServerOptions
): void {
  const { client, ensureCredentials, withAuditLog, handleApiError, rangeError } = ctx;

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
}
