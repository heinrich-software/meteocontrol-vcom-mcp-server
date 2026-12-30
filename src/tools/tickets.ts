import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { jsonResult } from "../toolResult";
import { omitUndefined } from "../utils/omitUndefined";
import {
  datetimeSchema,
  systemKeySchema,
  ticketAssigneeSchema,
  ticketCauseSchema,
  ticketDescriptionSchema,
  ticketDesignationSchema,
  ticketFieldServiceSchema,
  ticketFilterStatusSchema,
  ticketIdSchema,
  ticketIncludeInReportsSchema,
  ticketPrioritySchema,
  ticketSeveritySchema,
  ticketSummarySchema,
  ticketWriteStatusSchema,
  uniqueFilter
} from "../validation";
import { READ_ONLY_ANNOTATIONS } from "./shared";
import type { ServerOptions } from "../server";
import type { ToolContext } from "./shared";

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

const NO_UPDATE_FIELDS_MESSAGE = "Provide at least one field to update.";

/** Optional ticket fields shared by create_ticket and update_ticket. */
const writableTicketFields = {
  description: ticketDescriptionSchema.optional(),
  summary: ticketSummarySchema.optional(),
  priority: ticketPrioritySchema.optional(),
  status: ticketWriteStatusSchema.optional(),
  assignee: ticketAssigneeSchema.optional(),
  cause: ticketCauseSchema
    .optional()
    .describe("Ticket cause (max 255 characters). Use get_ticket_causes for valid values."),
  includeInReports: ticketIncludeInReportsSchema.optional(),
  fieldService: ticketFieldServiceSchema.optional()
};

export function registerTicketTools(
  server: McpServer,
  ctx: ToolContext,
  options: ServerOptions
): void {
  const { client, ensureCredentials, withAuditLog, handleApiError, rangeError } = ctx;

  server.registerTool(
    "get_tickets",
    {
      title: "List tickets",
      description:
        "List VCOM tickets with id, systemKey, designation, status, priority, severity and timestamps. Use get_ticket for assignee, cause, comments and outage. systemKey values come from get_systems; ticket IDs from this list feed get_ticket and get_alarms. All filters are optional; arrays match any given value, and status also accepts custom statuses.",
      inputSchema: z.object({
        systemKey: systemKeySchema.optional(),
        status: z.array(ticketFilterStatusSchema).min(1).max(20).optional(),
        priority: uniqueFilter(ticketPrioritySchema, 4).optional(),
        severity: uniqueFilter(ticketSeveritySchema, 3).optional(),
        assignee: ticketAssigneeSchema.optional(),
        createdFrom: datetimeSchema
          .optional()
          .describe("createdAt[from] as ISO 8601 datetime, e.g. 2026-01-01T00:00:00Z."),
        createdTo: datetimeSchema
          .optional()
          .describe("createdAt[to] as ISO 8601 datetime, e.g. 2026-01-31T23:59:59Z."),
        lastChangedFrom: datetimeSchema
          .optional()
          .describe("lastChangedAt[from] as ISO 8601 datetime, e.g. 2026-01-01T00:00:00Z."),
        lastChangedTo: datetimeSchema
          .optional()
          .describe("lastChangedAt[to] as ISO 8601 datetime, e.g. 2026-01-31T23:59:59Z.")
      }),
      annotations: READ_ONLY_ANNOTATIONS
    },
    async (filters, reqCtx) => {
      const configError = ensureCredentials();
      if (configError) return configError;

      const invalidRange =
        rangeError("createdFrom", "createdTo", filters.createdFrom, filters.createdTo) ??
        rangeError(
          "lastChangedFrom",
          "lastChangedTo",
          filters.lastChangedFrom,
          filters.lastChangedTo
        );
      if (invalidRange) return invalidRange;

      return withAuditLog("get_tickets", { ...filters }, async () => {
        try {
          const tickets = await client.getTickets(filters, { signal: reqCtx.mcpReq.signal });
          return jsonResult(tickets);
        } catch (error) {
          return handleApiError(error, "get_tickets", "get_tickets");
        }
      });
    }
  );

  if (options.enableWriteTools) {
    server.registerTool(
      "create_ticket",
      {
        title: "Create ticket",
        description:
          "Writes to VCOM: create a ticket and return its new ticketId. Get systemKey from get_systems and the cause values from get_ticket_causes. createdAt defaults to the current time.",
        inputSchema: z.object({
          systemKey: systemKeySchema,
          designation: ticketDesignationSchema,
          createdAt: datetimeSchema
            .optional()
            .describe(
              "Creation datetime in ISO 8601 format, e.g. 2026-01-01T00:00:00Z. Defaults to now."
            ),
          ...writableTicketFields
        }),
        annotations: WRITE_CREATE_ANNOTATIONS
      },
      async ({ createdAt, ...fields }, reqCtx) => {
        const configError = ensureCredentials();
        if (configError) return configError;

        const body = omitUndefined({
          ...fields,
          createdAt: createdAt ?? new Date().toISOString()
        });
        return withAuditLog(
          "create_ticket",
          { systemKey: body.systemKey, designation: body.designation.substring(0, 50) },
          async () => {
            try {
              const result = await client.createTicket(body, { signal: reqCtx.mcpReq.signal });
              return jsonResult(result);
            } catch (error) {
              return handleApiError(error, "create_ticket", "create_ticket");
            }
          }
        );
      }
    );

    server.registerTool(
      "update_ticket",
      {
        title: "Update ticket",
        description:
          "Writes to VCOM: update fields of an existing ticket; only the given fields change. Get the ticket ID from get_tickets and the cause values from get_ticket_causes.",
        inputSchema: z.object({
          ticketId: ticketIdSchema.describe(
            "The numeric ID of the ticket to update (digits only)."
          ),
          designation: ticketDesignationSchema.optional(),
          rectifiedAt: datetimeSchema
            .optional()
            .describe(
              "Datetime the problem was rectified in ISO 8601 format, e.g. 2026-01-01T00:00:00Z."
            ),
          ...writableTicketFields
        }),
        annotations: WRITE_UPDATE_ANNOTATIONS
      },
      async ({ ticketId, ...rawFields }, reqCtx) => {
        const configError = ensureCredentials();
        if (configError) return configError;

        const fields = omitUndefined(rawFields);
        const fieldNames = Object.keys(fields);
        if (fieldNames.length === 0) {
          return {
            isError: true,
            content: [{ type: "text" as const, text: NO_UPDATE_FIELDS_MESSAGE }]
          };
        }

        return withAuditLog("update_ticket", { ticketId, fields: fieldNames }, async () => {
          try {
            await client.updateTicket({ ticketId, ...fields }, { signal: reqCtx.mcpReq.signal });
            return jsonResult({ ticketId, updated: true });
          } catch (error) {
            return handleApiError(error, "update_ticket", "update_ticket");
          }
        });
      }
    );
  }
}
