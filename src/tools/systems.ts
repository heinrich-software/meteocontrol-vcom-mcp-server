import { McpServer } from "@modelcontextprotocol/server";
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

  server.registerTool(
    "get_systems",
    {
      title: "List systems",
      description:
        "List all systems the configured VCOM user can access, each with its key. Call this first: the key is the systemKey input of every other system tool.",
      inputSchema: z.object({}),
      annotations: READ_ONLY_ANNOTATIONS
    },
    async (_args, reqCtx) => {
      const configError = ensureCredentials();
      if (configError) return configError;

      return withAuditLog("get_systems", {}, async () => {
        try {
          const systems = await client.getSystems({ signal: reqCtx.mcpReq.signal });
          return jsonResult(systems);
        } catch (error) {
          return handleApiError(error, "get_systems", "get_systems");
        }
      });
    }
  );

  server.registerTool(
    "get_system_details",
    {
      title: "Get system details",
      description:
        "Get the master data of one system as VCOM stores it. Get systemKey from get_systems.",
      inputSchema: z.object({
        systemKey: systemKeySchema
      }),
      annotations: READ_ONLY_ANNOTATIONS
    },
    async ({ systemKey }, reqCtx) => {
      const configError = ensureCredentials();
      if (configError) return configError;

      return withAuditLog("get_system_details", { systemKey }, async () => {
        try {
          const details = await client.getSystemDetails(
            { systemKey },
            { signal: reqCtx.mcpReq.signal }
          );
          return jsonResult(details);
        } catch (error) {
          return handleApiError(error, "get_system_details", "get_system_details");
        }
      });
    }
  );

  server.registerTool(
    "get_technical_data",
    {
      title: "Get technical data",
      description:
        "Get technical data of a system: nominal power in kWp, site area, panels, inverters and system configurations. Get systemKey from get_systems.",
      inputSchema: z.object({
        systemKey: systemKeySchema
      }),
      annotations: READ_ONLY_ANNOTATIONS
    },
    async ({ systemKey }, reqCtx) => {
      const configError = ensureCredentials();
      if (configError) return configError;

      return withAuditLog("get_technical_data", { systemKey }, async () => {
        try {
          const data = await client.getTechnicalData(systemKey, { signal: reqCtx.mcpReq.signal });
          return jsonResult(data);
        } catch (error) {
          return handleApiError(error, "get_technical_data", "get_technical_data");
        }
      });
    }
  );

  server.registerTool(
    "get_last_data_input",
    {
      title: "Get last data input",
      description:
        "Get the timestamp of the last data VCOM received for a system; null means no data yet. Get systemKey from get_systems. Use it first to tell a data outage from a quiet system.",
      inputSchema: z.object({
        systemKey: systemKeySchema
      }),
      annotations: READ_ONLY_ANNOTATIONS
    },
    async ({ systemKey }, reqCtx) => {
      const configError = ensureCredentials();
      if (configError) return configError;

      return withAuditLog("get_last_data_input", { systemKey }, async () => {
        try {
          const data = await client.getLastDataInput(systemKey, { signal: reqCtx.mcpReq.signal });
          return jsonResult(data);
        } catch (error) {
          return handleApiError(error, "get_last_data_input", "get_last_data_input");
        }
      });
    }
  );

  server.registerTool(
    "get_virtual_meters",
    {
      title: "List virtual meters",
      description:
        "List the virtual meters of a system with id, name and serial number. Get systemKey from get_systems; the meter id is the deviceId of get_virtual_meter_readings.",
      inputSchema: z.object({
        systemKey: systemKeySchema
      }),
      annotations: READ_ONLY_ANNOTATIONS
    },
    async ({ systemKey }, reqCtx) => {
      const configError = ensureCredentials();
      if (configError) return configError;

      return withAuditLog("get_virtual_meters", { systemKey }, async () => {
        try {
          const meters = await client.getVirtualMeters(systemKey, { signal: reqCtx.mcpReq.signal });
          return jsonResult(meters);
        } catch (error) {
          return handleApiError(error, "get_virtual_meters", "get_virtual_meters");
        }
      });
    }
  );

  server.registerTool(
    "get_virtual_meter_readings",
    {
      title: "Get virtual meter readings",
      description:
        "Get the readings (id, type auto or manual, timestamp, value) of one virtual meter. Get systemKey from get_systems and deviceId from get_virtual_meters. Without from and to, only the latest reading is returned.",
      inputSchema: z.object({
        systemKey: systemKeySchema,
        deviceId: idSchema(100).describe("The ID of the virtual meter."),
        from: dateSchema
          .optional()
          .describe("Optional start date in YYYY-MM-DD or ISO 8601 format."),
        to: dateSchema.optional().describe("Optional end date in YYYY-MM-DD or ISO 8601 format."),
        type: z.enum(["all", "auto", "manual"]).optional().describe("Filter by reading type.")
      }),
      annotations: READ_ONLY_ANNOTATIONS
    },
    async ({ systemKey, deviceId, from, to, type }, reqCtx) => {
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
              { signal: reqCtx.mcpReq.signal }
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
