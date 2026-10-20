import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { jsonResult } from "../toolResult";
import { datetimeSchema, numericIdSchema, systemKeySchema } from "../validation";
import { READ_ONLY_ANNOTATIONS } from "./shared";
import type { ServerOptions } from "../server";
import type { ToolContext } from "./shared";

const MAX_FILTER_VALUES = 20;

const typeFilterSchema = z.array(z.string().min(1).max(50)).min(1).max(MAX_FILTER_VALUES);
const uniqueFilter = <T extends string>(schema: z.ZodType<T>, max: number) =>
  z
    .array(schema)
    .min(1)
    .max(max)
    .refine((values) => new Set(values).size === values.length, {
      message: "Filter values must be unique."
    });

const datetimeFilter = (key: string) =>
  datetimeSchema
    .optional()
    .describe(`${key} as ISO 8601 datetime with time part, e.g. 2026-01-01T00:00:00Z.`);

export function registerAlarmTools(
  server: McpServer,
  ctx: ToolContext,
  _options: ServerOptions
): void {
  const { client, ensureCredentials, withAuditLog, handleApiError, rangeError } = ctx;

  server.registerTool(
    "get_alarms",
    {
      title: "List alarms",
      description:
        "List VCOM alarms (open by default) with type, component, severity, start, duration, affected power and losses. systemKey values come from get_systems and ticket IDs from get_tickets. Returns at most the 1000 most recently updated alarms, so narrow with systemKey, status, severity or time filters. All filters are optional; arrays match any given value.",
      inputSchema: {
        systemKey: z
          .array(systemKeySchema)
          .min(1)
          .max(MAX_FILTER_VALUES)
          .optional()
          .describe("1-20 system keys from get_systems."),
        status: uniqueFilter(z.enum(["open", "closed"]), 2)
          .optional()
          .describe("Alarm status. Defaults to open if omitted; pass both to include closed."),
        severity: uniqueFilter(z.enum(["normal", "high", "critical"]), 3)
          .optional()
          .describe("Alarm severity: normal, high or critical. Pass several to match any."),
        alarmType: typeFilterSchema
          .optional()
          .describe("Alarm types such as total-outage or misproduction (1-20 values)."),
        componentType: typeFilterSchema
          .optional()
          .describe("Component types such as system or inverter (1-20 values)."),
        ticketIds: z
          .array(numericIdSchema("ticketIds"))
          .min(1)
          .max(MAX_FILTER_VALUES)
          .optional()
          .describe("1-20 numeric ticket IDs from get_tickets."),
        createdFrom: datetimeFilter("createdAt[from]"),
        createdTo: datetimeFilter("createdAt[to]"),
        lastChangedFrom: datetimeFilter("lastChangedAt[from]"),
        lastChangedTo: datetimeFilter("lastChangedAt[to]"),
        startedFrom: datetimeFilter("startedAt[from]"),
        startedTo: datetimeFilter("startedAt[to]")
      },
      annotations: READ_ONLY_ANNOTATIONS
    },
    async (filters, extra) => {
      const configError = ensureCredentials();
      if (configError) return configError;

      const invalidRange =
        rangeError("createdFrom", "createdTo", filters.createdFrom, filters.createdTo) ??
        rangeError(
          "lastChangedFrom",
          "lastChangedTo",
          filters.lastChangedFrom,
          filters.lastChangedTo
        ) ??
        rangeError("startedFrom", "startedTo", filters.startedFrom, filters.startedTo);
      if (invalidRange) return invalidRange;

      return withAuditLog("get_alarms", { ...filters }, async () => {
        try {
          const alarms = await client.getAlarms(filters, { signal: extra.signal });
          return jsonResult(alarms);
        } catch (error) {
          return handleApiError(error, "get_alarms", "get_alarms");
        }
      });
    }
  );

  server.registerTool(
    "get_alarm",
    {
      title: "Get alarm",
      description:
        "Get one VCOM alarm with component, severity, status, duration, losses and closing details. The alarm ID comes from get_alarms.",
      inputSchema: {
        alarmId: numericIdSchema("alarmId").describe(
          "The numeric ID of the alarm from get_alarms (digits only)."
        )
      },
      annotations: READ_ONLY_ANNOTATIONS
    },
    async ({ alarmId }, extra) => {
      const configError = ensureCredentials();
      if (configError) return configError;

      return withAuditLog("get_alarm", { alarmId }, async () => {
        try {
          const alarm = await client.getAlarm(alarmId, { signal: extra.signal });
          return jsonResult(alarm);
        } catch (error) {
          return handleApiError(error, "get_alarm", "get_alarm");
        }
      });
    }
  );
}
