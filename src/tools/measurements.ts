import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { jsonResult } from "../toolResult";
import {
  BULK_MAX_SPAN,
  MAX_SPAN,
  abbreviationSchema,
  bulkResolutionSchema,
  calculationResolutionSchema,
  dateSchema,
  datetimeSchema,
  forecastCategorySchema,
  forecastResolutionSchema,
  forecastWindowError,
  idSchema,
  measurementResolutionSchema,
  pairError,
  satelliteResolutionSchema,
  systemKeySchema
} from "../validation";
import { READ_ONLY_ANNOTATIONS, errorResult, spanErrorResult } from "./shared";
import type { ServerOptions } from "../server";
import type { ToolContext } from "./shared";

const CALCULATION_RESOLUTION_ERROR =
  'Calculations support the resolutions day, month and year. Omit resolution for day, or set source to "basics" for finer resolutions.';

const sourceEnum = z.enum(["basics", "calculations"]);

const measurementSourceSchema = sourceEnum.describe(
  'Data source, defaults to "basics" (measured values). "calculations" returns VCOM-calculated values such as PR (performance ratio), VFG (availability) and E_N (normalized production).'
);

const abbreviationSourceSchema = sourceEnum.describe(
  'Which IDs to list, defaults to "basics". basics lists measured values; calculations lists VCOM-calculated IDs such as PR, VFG, E_N.'
);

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
      description:
        'List the measurement abbreviation IDs available for a system. Get systemKey from get_systems; use the IDs as measurementType in get_measurements, with the same source. With source "calculations" it lists VCOM-calculated values such as PR (performance ratio), VFG (availability) and E_N (normalized production).',
      inputSchema: { systemKey: systemKeySchema, source: abbreviationSourceSchema.optional() },
      annotations: READ_ONLY_ANNOTATIONS
    },
    async ({ systemKey, source }, extra) => {
      const configError = ensureCredentials();
      if (configError) return configError;

      return withAuditLog("get_abbreviations", { systemKey, source }, async () => {
        try {
          const options = { signal: extra.signal };
          const abbreviations =
            source === "calculations"
              ? await client.getCalculationAbbreviations(systemKey, options)
              : await client.getBasicsAbbreviations(systemKey, options);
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
        'Get measurements of a system for a time range as a flat list of timestamp, type and value points; values may be null when VCOM reports no numeric value. Get systemKey from get_systems and the IDs from get_abbreviations (same source). Max 20 IDs, and every 5 IDs cost one API request; max span depends on resolution (see resolution). With source "calculations" it returns PR (performance ratio), VFG (availability) and E_N (normalized production), only in day, month or year resolution.',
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
            "Data resolution, defaults to interval (day for source calculations, which only supports day, month, year). Max span: 31 days (interval, fifteen-minutes, thirty-minutes, hour), 60 days (day), 1 year (month), unlimited (year)."
          ),
        source: measurementSourceSchema.optional()
      },
      annotations: READ_ONLY_ANNOTATIONS
    },
    async ({ systemKey, startDate, endDate, measurementType, resolution, source }, extra) => {
      const configError = ensureCredentials();
      if (configError) return configError;
      const isCalculation = source === "calculations";
      if (
        isCalculation &&
        resolution &&
        !calculationResolutionSchema.safeParse(resolution).success
      ) {
        return errorResult(CALCULATION_RESOLUTION_ERROR);
      }
      const invalidRange = rangeError("startDate", "endDate", startDate, endDate);
      if (invalidRange) return invalidRange;
      const effectiveResolution = resolution ?? (isCalculation ? "day" : "interval");
      const tooLong = spanErrorResult(
        startDate,
        endDate,
        MAX_SPAN[effectiveResolution],
        effectiveResolution
      );
      if (tooLong) return tooLong;

      return withAuditLog(
        "get_measurements",
        { systemKey, startDate, endDate, measurementType, resolution, source },
        async () => {
          try {
            const measurements = await client.getMeasurements(
              { systemKey, startDate, endDate, measurementType, resolution, source },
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
        "Get bulk measurements of a system for a time range, grouped by timestamp, optionally filtered by abbreviations and devices. Get systemKey from get_systems, abbreviations from get_abbreviations and device IDs from get_devices. The time range is at most 24 hours; at most 20 abbreviations and 50 device IDs. The minute resolution is supported only for blue'Log XM/XC devices with firmware 2.0 or newer.",
      inputSchema: {
        systemKey: systemKeySchema,
        from: dateSchema.describe("Start date/time in YYYY-MM-DD or ISO 8601 format."),
        to: dateSchema.describe(
          "End date/time in YYYY-MM-DD or ISO 8601 format. At most 24 hours after from."
        ),
        resolution: bulkResolutionSchema
          .optional()
          .describe(
            "Data resolution, defaults to interval. Minute resolution requires a blue'Log XM/XC with firmware 2.0 or newer."
          ),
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
        "Get satellite-based irradiance values for a system as timestamp and value points, useful as a reference for performance analysis. Get systemKey from get_systems. Max span depends on resolution: 31 days (interval, hour), 60 days (day), 1 year (month), unlimited (year).",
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
      title: "Get power forecast",
      description:
        "Get the short-term power forecast of a system. Get systemKey from get_systems. Without from and to the API returns now to now + 48 hours; with both, the span is at most 1 month and future values reach at most 96 hours. A category above the contract category returns 403. For long-term monthly yield use get_yield_projection.",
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
