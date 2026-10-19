import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { jsonResult } from "../toolResult";
import {
  BULK_MAX_SPAN,
  MAX_SPAN,
  abbreviationSchema,
  bulkResolutionSchema,
  dateSchema,
  datetimeSchema,
  forecastCategorySchema,
  forecastResolutionSchema,
  forecastWindowError,
  idSchema,
  measurementResolutionSchema,
  pairError,
  satelliteResolutionSchema,
  spanError,
  systemKeySchema
} from "../validation";
import { READ_ONLY_ANNOTATIONS } from "./shared";
import type { ServerOptions } from "../server";
import type { ToolContext, ToolErrorResult } from "./shared";

function errorResult(text: string): ToolErrorResult {
  return { isError: true, content: [{ type: "text" as const, text }] };
}

function spanErrorResult(
  from: string,
  to: string,
  limit: Parameters<typeof spanError>[2],
  resolution: string
): ToolErrorResult | null {
  const message = spanError(from, to, limit, resolution);
  return message ? errorResult(message) : null;
}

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
      description: "List the measurement abbreviations/types available for a system.",
      inputSchema: { systemKey: systemKeySchema },
      annotations: READ_ONLY_ANNOTATIONS
    },
    async ({ systemKey }, extra) => {
      const configError = ensureCredentials();
      if (configError) return configError;

      return withAuditLog("get_abbreviations", { systemKey }, async () => {
        try {
          const abbreviations = await client.getBasicsAbbreviations(systemKey, {
            signal: extra.signal
          });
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
          .array(abbreviationSchema)
          .min(1)
          .max(20)
          .describe(
            "List of measurement abbreviations to retrieve (e.g., 'E_Z_EVU'). Use get_abbreviations to list the IDs for a system. Max 20 types."
          ),
        resolution: measurementResolutionSchema
          .optional()
          .describe(
            "Data resolution, defaults to interval. Max span: 31 days (interval, fifteen-minutes, thirty-minutes, hour), 60 days (day), 1 year (month), unlimited (year)."
          )
      },
      annotations: READ_ONLY_ANNOTATIONS
    },
    async ({ systemKey, startDate, endDate, measurementType, resolution }, extra) => {
      const configError = ensureCredentials();
      if (configError) return configError;
      const invalidRange = rangeError("startDate", "endDate", startDate, endDate);
      if (invalidRange) return invalidRange;
      const effectiveResolution = resolution ?? "interval";
      const tooLong = spanErrorResult(
        startDate,
        endDate,
        MAX_SPAN[effectiveResolution],
        effectiveResolution
      );
      if (tooLong) return tooLong;

      return withAuditLog(
        "get_measurements",
        { systemKey, startDate, endDate, measurementType, resolution },
        async () => {
          try {
            const measurements = await client.getMeasurements(
              { systemKey, startDate, endDate, measurementType, resolution },
              { signal: extra.signal }
            );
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
      description:
        "Retrieve bulk measurements for a system and time range of at most 24 hours, optionally filtered by abbreviations and devices.",
      inputSchema: {
        systemKey: systemKeySchema,
        from: dateSchema.describe("Start date/time in YYYY-MM-DD or ISO 8601 format."),
        to: dateSchema.describe(
          "End date/time in YYYY-MM-DD or ISO 8601 format. At most 24 hours after from."
        ),
        resolution: bulkResolutionSchema
          .optional()
          .describe("Data resolution, defaults to interval."),
        abbreviations: z
          .array(abbreviationSchema)
          .min(1)
          .max(20)
          .optional()
          .describe("Only return these measurement abbreviations (max 20)."),
        deviceIds: z
          .array(idSchema(100))
          .min(1)
          .max(50)
          .optional()
          .describe("Only return these device IDs (max 50).")
      },
      annotations: READ_ONLY_ANNOTATIONS
    },
    async ({ systemKey, from, to, resolution, abbreviations, deviceIds }, extra) => {
      const configError = ensureCredentials();
      if (configError) return configError;
      const invalidRange = rangeError("from", "to", from, to);
      if (invalidRange) return invalidRange;
      const tooLong = spanErrorResult(from, to, BULK_MAX_SPAN, resolution ?? "interval");
      if (tooLong) return tooLong;

      const params = { systemKey, from, to, resolution, abbreviations, deviceIds };
      return withAuditLog("get_bulk_measurements", params, async () => {
        try {
          const data = await client.getBulkMeasurements(params, { signal: extra.signal });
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
        resolution: satelliteResolutionSchema
          .optional()
          .describe(
            "Data resolution, defaults to hour. Max span: 31 days (interval, hour), 60 days (day), 1 year (month), unlimited (year)."
          )
      },
      annotations: READ_ONLY_ANNOTATIONS
    },
    async ({ systemKey, from, to, resolution }, extra) => {
      const configError = ensureCredentials();
      if (configError) return configError;
      const invalidRange = rangeError("from", "to", from, to);
      if (invalidRange) return invalidRange;
      const effectiveResolution = resolution ?? "hour";
      const tooLong = spanErrorResult(from, to, MAX_SPAN[effectiveResolution], effectiveResolution);
      if (tooLong) return tooLong;

      return withAuditLog(
        "get_satellite_irradiance",
        { systemKey, from, to, resolution },
        async () => {
          try {
            const data = await client.getSatelliteIrradiance(
              { systemKey, from, to, resolution },
              { signal: extra.signal }
            );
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
      description:
        "Get the power forecast for a system. Without from/to the API returns now to now + 48 hours. With from/to (both required) the span is limited to 1 month and future values to 96 hours from now. A category above the contract category returns 403.",
      inputSchema: {
        systemKey: systemKeySchema,
        from: datetimeSchema
          .optional()
          .describe("Start datetime in ISO 8601 format, e.g. 2026-01-01T00:00:00Z."),
        to: datetimeSchema
          .optional()
          .describe("End datetime in ISO 8601 format, e.g. 2026-01-02T00:00:00Z."),
        resolution: forecastResolutionSchema
          .optional()
          .describe("Forecast resolution, defaults to fifteen-minutes."),
        category: forecastCategorySchema
          .optional()
          .describe(
            "Forecast category, defaults to the contract category. Must not exceed it (otherwise HTTP 403)."
          )
      },
      annotations: READ_ONLY_ANNOTATIONS
    },
    async ({ systemKey, from, to, resolution, category }, extra) => {
      const configError = ensureCredentials();
      if (configError) return configError;
      const pairing = pairError(from, to);
      if (pairing) return errorResult(pairing);
      const invalidRange = rangeError("from", "to", from, to);
      if (invalidRange) return invalidRange;
      const windowMessage = forecastWindowError(from, to);
      if (windowMessage) return errorResult(windowMessage);

      const params = { systemKey, from, to, resolution, category };
      return withAuditLog("get_forecast", params, async () => {
        try {
          const data = await client.getForecast(params, { signal: extra.signal });
          return jsonResult(data);
        } catch (error) {
          return handleApiError(error, "get_forecast", "get_forecast");
        }
      });
    }
  );
}
