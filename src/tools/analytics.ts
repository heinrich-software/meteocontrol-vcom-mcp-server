import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { jsonResult } from "../toolResult";
import {
  MAX_SPAN,
  dateOnlySchema,
  dateSchema,
  deviceIdsSchema,
  inverterPrResolutionSchema,
  simulationResolutionSchema,
  systemKeySchema
} from "../validation";
import { READ_ONLY_ANNOTATIONS, spanErrorResult } from "./shared";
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
      inputSchema: {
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
      },
      annotations: READ_ONLY_ANNOTATIONS
    },
    async ({ systemKey, from, to, resolution, considerPowerControl }, extra) => {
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
          const data = await client.getSimulation(params, { signal: extra.signal });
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
        'Get the performance ratio (PR, %) per inverter and timestamp. Get systemKey from get_systems and deviceIds from get_devices with deviceType "inverters". Returns PR values per timestamp and inverter. Max 10 inverters; max span 60 days (day) or 1 year (month).',
      inputSchema: {
        systemKey: systemKeySchema,
        from: dateOnlySchema.describe("Start date in YYYY-MM-DD format (no time)."),
        to: dateOnlySchema.describe("End date in YYYY-MM-DD format (no time)."),
        deviceIds: deviceIdsSchema.describe(
          'Inverter device IDs from get_devices with deviceType "inverters" (1-10).'
        ),
        resolution: inverterPrResolutionSchema
          .optional()
          .describe("Data resolution, defaults to day.")
      },
      annotations: READ_ONLY_ANNOTATIONS
    },
    async ({ systemKey, from, to, deviceIds, resolution }, extra) => {
      const configError = ensureCredentials();
      if (configError) return configError;
      const invalidRange = rangeError("from", "to", from, to);
      if (invalidRange) return invalidRange;
      const effectiveResolution = resolution ?? "day";
      const tooLong = spanErrorResult(from, to, MAX_SPAN[effectiveResolution], effectiveResolution);
      if (tooLong) return tooLong;

      const params = { systemKey, from, to, deviceIds, resolution };
      return withAuditLog("get_inverter_pr", params, async () => {
        try {
          const data = await client.getInverterPr(params, { signal: extra.signal });
          return jsonResult(data);
        } catch (error) {
          return handleApiError(error, "get_inverter_pr", "get_inverter_pr");
        }
      });
    }
  );
}
