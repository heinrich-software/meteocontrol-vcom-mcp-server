import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { jsonResult } from "../toolResult";
import {
  MAX_SPAN,
  dateOnlySchema,
  dateSchema,
  deviceIdsSchema,
  inverterPrResolutionSchema,
  pairError,
  savingsResolutionSchema,
  simulationResolutionSchema,
  systemKeySchema
} from "../validation";
import { READ_ONLY_ANNOTATIONS, errorResult, spanErrorResult } from "./shared";
import type { ServerOptions } from "../server";
import type { ToolContext } from "./shared";

export function registerAnalyticsTools(
  server: McpServer,
  ctx: ToolContext,
  _options: ServerOptions
): void {
  const { client, ensureCredentials, withAuditLog, handleApiError, rangeError } = ctx;

  server.registerTool(
    "get_simulation",
    {
      title: "Get simulated yield",
      description:
        "Get the simulated yield (expected, min and max per timestamp) of a system, for comparison with measured production. Get systemKey from get_systems. Max span: 31 days (interval), 60 days (day), 1 year (month), unlimited (year).",
      inputSchema: z.object({
        systemKey: systemKeySchema,
        from: dateSchema.describe("Start date/time in YYYY-MM-DD or ISO 8601 format."),
        to: dateSchema.describe("End date/time in YYYY-MM-DD or ISO 8601 format."),
        resolution: simulationResolutionSchema
          .optional()
          .describe(
            "Data resolution, defaults to interval. Systems without a sensor only support day or coarser."
          ),
        considerPowerControl: z
          .boolean()
          .optional()
          .describe("Whether power control curtailment is considered, defaults to true.")
      }),
      annotations: READ_ONLY_ANNOTATIONS
    },
    async ({ systemKey, from, to, resolution, considerPowerControl }, reqCtx) => {
      const configError = ensureCredentials();
      if (configError) return configError;
      const invalidRange = rangeError("from", "to", from, to);
      if (invalidRange) return invalidRange;
      const effectiveResolution = resolution ?? "interval";
      const tooLong = spanErrorResult(from, to, MAX_SPAN[effectiveResolution], effectiveResolution);
      if (tooLong) return tooLong;

      const params = { systemKey, from, to, resolution, considerPowerControl };
      return withAuditLog("get_simulation", params, async () => {
        try {
          const data = await client.getSimulation(params, { signal: reqCtx.mcpReq.signal });
          return jsonResult(data);
        } catch (error) {
          return handleApiError(error, "get_simulation", "get_simulation");
        }
      });
    }
  );

  server.registerTool(
    "get_inverter_pr",
    {
      title: "Get inverter performance ratio",
      description:
        'Get the performance ratio (PR) per inverter and timestamp. Get systemKey from get_systems and deviceIds from get_devices with deviceType "inverters". Max 10 inverters; max span 60 days (day) or 1 year (month).',
      inputSchema: z.object({
        systemKey: systemKeySchema,
        from: dateOnlySchema.describe("Start date in YYYY-MM-DD format (no time)."),
        to: dateOnlySchema.describe("End date in YYYY-MM-DD format (no time)."),
        deviceIds: deviceIdsSchema.describe(
          'Inverter device IDs from get_devices with deviceType "inverters" (1-10).'
        ),
        resolution: inverterPrResolutionSchema
          .optional()
          .describe("Data resolution, defaults to day.")
      }),
      annotations: READ_ONLY_ANNOTATIONS
    },
    async ({ systemKey, from, to, deviceIds, resolution }, reqCtx) => {
      const configError = ensureCredentials();
      if (configError) return configError;
      const invalidRange = rangeError("from", "to", from, to);
      if (invalidRange) return invalidRange;
      const effectiveResolution = resolution ?? "day";
      const tooLong = spanErrorResult(
        from,
        to,
        MAX_SPAN[effectiveResolution],
        effectiveResolution,
        effectiveResolution !== "month"
      );
      if (tooLong) return tooLong;

      const params = { systemKey, from, to, deviceIds, resolution };
      return withAuditLog("get_inverter_pr", params, async () => {
        try {
          const data = await client.getInverterPr(params, { signal: reqCtx.mcpReq.signal });
          return jsonResult(data);
        } catch (error) {
          return handleApiError(error, "get_inverter_pr", "get_inverter_pr");
        }
      });
    }
  );

  server.registerTool(
    "get_kpi_targets",
    {
      title: "Get KPI targets",
      description:
        'Get the 12 monthly target values (January to December) for the performance ratio or availability of a system. Get systemKey from get_systems. PR targets pair with the calculations ID PR, availability targets with VFG. Read actual values with get_measurements and source "calculations".',
      inputSchema: z.object({
        systemKey: systemKeySchema,
        kind: z.enum(["pr", "availability"]).describe("Which target to read: pr or availability.")
      }),
      annotations: READ_ONLY_ANNOTATIONS
    },
    async ({ systemKey, kind }, reqCtx) => {
      const configError = ensureCredentials();
      if (configError) return configError;

      const params = { systemKey, kind };
      return withAuditLog("get_kpi_targets", params, async () => {
        try {
          const data = await client.getKpiTargets(params, { signal: reqCtx.mcpReq.signal });
          return jsonResult(data);
        } catch (error) {
          return handleApiError(error, "get_kpi_targets", "get_kpi_targets");
        }
      });
    }
  );

  server.registerTool(
    "get_environmental_savings",
    {
      title: "Get environmental savings",
      description:
        "Get the CO2 savings (kg) or the tree equivalents of a system per timestamp; values may be null. Get systemKey from get_systems. Without from and to, one aggregated lifetime value is returned; resolution only works together with from and to.",
      inputSchema: z.object({
        systemKey: systemKeySchema,
        kind: z
          .enum(["co2", "tree"])
          .describe("co2 returns kg of CO2, tree returns tree equivalents."),
        from: dateSchema
          .optional()
          .describe("Start date/time in YYYY-MM-DD or ISO 8601 format. Give together with to."),
        to: dateSchema
          .optional()
          .describe("End date/time in YYYY-MM-DD or ISO 8601 format. Give together with from."),
        resolution: savingsResolutionSchema
          .optional()
          .describe("Data resolution, defaults to day. Requires from and to.")
      }),
      annotations: READ_ONLY_ANNOTATIONS
    },
    async ({ systemKey, kind, from, to, resolution }, reqCtx) => {
      const configError = ensureCredentials();
      if (configError) return configError;
      const pairing = pairError(from, to);
      if (pairing) return errorResult(pairing);
      if (resolution !== undefined && from === undefined) {
        return errorResult("resolution requires from and to. Provide both or omit resolution.");
      }
      const invalidRange = rangeError("from", "to", from, to);
      if (invalidRange) return invalidRange;

      const params = { systemKey, kind, from, to, resolution };
      return withAuditLog("get_environmental_savings", params, async () => {
        try {
          const data = await client.getEnvironmentalSavings(params, {
            signal: reqCtx.mcpReq.signal
          });
          return jsonResult(data);
        } catch (error) {
          return handleApiError(error, "get_environmental_savings", "get_environmental_savings");
        }
      });
    }
  );

  server.registerTool(
    "get_yield_projection",
    {
      title: "Get yield projection",
      description:
        "Get the long-term projected specific energy yield per month of a system, either the standard forecast or the alternative yield; it is not the short-term power forecast of get_forecast. Get systemKey from get_systems. The resolution is fixed to month, so use whole months for from and to.",
      inputSchema: z.object({
        systemKey: systemKeySchema,
        kind: z
          .enum(["forecast", "alternative"])
          .describe(
            "forecast for the standard yield projection, alternative for the alternative one."
          ),
        from: dateSchema.describe("Start date/time in YYYY-MM-DD or ISO 8601 format."),
        to: dateSchema.describe("End date/time in YYYY-MM-DD or ISO 8601 format.")
      }),
      annotations: READ_ONLY_ANNOTATIONS
    },
    async ({ systemKey, kind, from, to }, reqCtx) => {
      const configError = ensureCredentials();
      if (configError) return configError;
      const invalidRange = rangeError("from", "to", from, to);
      if (invalidRange) return invalidRange;

      const params = { systemKey, kind, from, to };
      return withAuditLog("get_yield_projection", params, async () => {
        try {
          const data = await client.getYieldProjection(params, { signal: reqCtx.mcpReq.signal });
          return jsonResult(data);
        } catch (error) {
          return handleApiError(error, "get_yield_projection", "get_yield_projection");
        }
      });
    }
  );
}
