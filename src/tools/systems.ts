import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { jsonResult } from "../toolResult";
import { dateSchema, idSchema, systemKeySchema } from "../validation";
import { READ_ONLY_ANNOTATIONS } from "./shared";
import type { ServerOptions } from "../server";
import type { ToolContext } from "./shared";

export function registerSystemTools(
  server: McpServer,
  ctx: ToolContext,
  _options: ServerOptions
): void {
  const { client, ensureCredentials, withAuditLog, handleApiError, rangeError } = ctx;

  // Tool: get_systems
  server.registerTool(
    "get_systems",
    {
      title: "List systems",
      description: "Get a list of all systems the configured VCOM user can access.",
      inputSchema: {},
      annotations: READ_ONLY_ANNOTATIONS
    },
    async (_args, extra) => {
      const configError = ensureCredentials();
      if (configError) return configError;

      return withAuditLog("get_systems", {}, async () => {
        try {
          const systems = await client.getSystems({ signal: extra.signal });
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
    async ({ systemKey }, extra) => {
      const configError = ensureCredentials();
      if (configError) return configError;

      return withAuditLog("get_system_details", { systemKey }, async () => {
        try {
          const details = await client.getSystemDetails({ systemKey }, { signal: extra.signal });
          return jsonResult(details);
        } catch (error) {
          return handleApiError(error, "get_system_details", "get_system_details");
        }
      });
    }
  );

  // Tool: get_technical_data
  server.registerTool(
    "get_technical_data",
    {
      title: "Get technical data",
      description:
        "Get technical data for a system: nominal power in kWp, site area, panels, inverters and system configurations.",
      inputSchema: {
        systemKey: systemKeySchema
      },
      annotations: READ_ONLY_ANNOTATIONS
    },
    async ({ systemKey }, extra) => {
      const configError = ensureCredentials();
      if (configError) return configError;

      return withAuditLog("get_technical_data", { systemKey }, async () => {
        try {
          const data = await client.getTechnicalData(systemKey, { signal: extra.signal });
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
    async ({ systemKey }, extra) => {
      const configError = ensureCredentials();
      if (configError) return configError;

      return withAuditLog("get_last_data_input", { systemKey }, async () => {
        try {
          const data = await client.getLastDataInput(systemKey, { signal: extra.signal });
          return jsonResult(data);
        } catch (error) {
          return handleApiError(error, "get_last_data_input", "get_last_data_input");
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
    async ({ systemKey }, extra) => {
      const configError = ensureCredentials();
      if (configError) return configError;

      return withAuditLog("get_virtual_meters", { systemKey }, async () => {
        try {
          const meters = await client.getVirtualMeters(systemKey, { signal: extra.signal });
          return jsonResult(meters);
        } catch (error) {
          return handleApiError(error, "get_virtual_meters", "get_virtual_meters");
        }
      });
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
    async ({ systemKey, deviceId, from, to, type }, extra) => {
      const configError = ensureCredentials();
      if (configError) return configError;
      const invalidRange = rangeError("from", "to", from, to);
      if (invalidRange) return invalidRange;

      return withAuditLog(
        "get_virtual_meter_readings",
        { systemKey, deviceId, from, to, type },
        async () => {
          try {
            const data = await client.getVirtualMeterReadings(
              { systemKey, deviceId, from, to, type },
              { signal: extra.signal }
            );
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
}
