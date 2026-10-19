import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { jsonResult } from "../toolResult";
import { omitUndefined } from "../utils/omitUndefined";
import {
  dateSchema,
  idSchema,
  systemKeySchema,
  ticketAssigneeSchema,
  ticketCauseSchema,
  ticketDescriptionSchema,
  ticketDesignationSchema,
  ticketFieldServiceSchema,
  ticketFilterStatusSchema,
  ticketIncludeInReportsSchema,
  ticketPrioritySchema,
  ticketSeveritySchema,
  ticketSummarySchema,
  ticketWriteStatusSchema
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
  cause: ticketCauseSchema.optional(),
  includeInReports: ticketIncludeInReportsSchema.optional(),
  fieldService: ticketFieldServiceSchema.optional()
};

export function registerTicketTools(
  server: McpServer,
  ctx: ToolContext,
  options: ServerOptions
): void {
  const { client, ensureCredentials, withAuditLog, handleApiError, rangeError } = ctx;

  // Tool: get_tickets
  server.registerTool(
    "get_tickets",
    {
      title: "List tickets",
      description:
        "List VCOM tickets. All filters are optional; arrays match any of the given values. Status accepts custom statuses.",
      inputSchema: {
        systemKey: systemKeySchema.optional(),
        status: z.array(ticketFilterStatusSchema).optional(),
        priority: z.array(ticketPrioritySchema).optional(),
        severity: z.array(ticketSeveritySchema).optional(),
        assignee: ticketAssigneeSchema.optional(),
        createdFrom: dateSchema.optional().describe("createdAt[from] (YYYY-MM-DD or ISO 8601)."),
        createdTo: dateSchema.optional().describe("createdAt[to] (YYYY-MM-DD or ISO 8601)."),
        lastChangedFrom: dateSchema
          .optional()
          .describe("lastChangedAt[from] (YYYY-MM-DD or ISO 8601)."),
        lastChangedTo: dateSchema.optional().describe("lastChangedAt[to] (YYYY-MM-DD or ISO 8601).")
      },
      annotations: READ_ONLY_ANNOTATIONS
    },
    async (filters) => {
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
          const tickets = await client.getTickets(filters);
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
        description:
          "Writes to VCOM: create a ticket. createdAt defaults to the current time. Returns the new ticketId.",
        inputSchema: {
          systemKey: systemKeySchema,
          designation: ticketDesignationSchema,
          createdAt: dateSchema
            .optional()
            .describe("Creation date (YYYY-MM-DD or ISO 8601). Defaults to now."),
          ...writableTicketFields
        },
        annotations: WRITE_CREATE_ANNOTATIONS
      },
      async ({ createdAt, ...fields }) => {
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
              const result = await client.createTicket(body);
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
        description:
          "Writes to VCOM: update fields of an existing ticket. Only the given fields change.",
        inputSchema: {
          ticketId: idSchema(100).describe("The ID of the ticket to update."),
          designation: ticketDesignationSchema.optional(),
          rectifiedAt: dateSchema
            .optional()
            .describe("Date the problem was rectified (YYYY-MM-DD or ISO 8601)."),
          ...writableTicketFields
        },
        annotations: WRITE_UPDATE_ANNOTATIONS
      },
      async ({ ticketId, ...rawFields }) => {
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
            await client.updateTicket({ ticketId, ...fields });
            return jsonResult({ ticketId, updated: true });
          } catch (error) {
            return handleApiError(error, "update_ticket", "update_ticket");
          }
        });
      }
    );
  }
}
