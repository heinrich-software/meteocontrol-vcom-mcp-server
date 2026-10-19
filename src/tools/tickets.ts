import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { jsonResult } from "../toolResult";
import {
  idSchema,
  limitSchema,
  prioritySchema,
  systemKeySchema,
  ticketDescriptionSchema,
  ticketStatusSchema,
  ticketTitleSchema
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

export function registerTicketTools(
  server: McpServer,
  ctx: ToolContext,
  options: ServerOptions
): void {
  const { client, ensureCredentials, withAuditLog, handleApiError } = ctx;

  // Tool: get_tickets
  server.registerTool(
    "get_tickets",
    {
      title: "List tickets",
      description: "List support tickets for a specific system or general.",
      inputSchema: {
        systemKey: systemKeySchema.optional(),
        status: ticketStatusSchema,
        limit: limitSchema
      },
      annotations: READ_ONLY_ANNOTATIONS
    },
    async ({ systemKey, status, limit }) => {
      const configError = ensureCredentials();
      if (configError) return configError;

      return withAuditLog("get_tickets", { systemKey, status, limit }, async () => {
        try {
          const tickets = await client.getTickets({ systemKey, status, limit });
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
        description: "Writes to VCOM: create a new support ticket.",
        inputSchema: {
          systemKey: systemKeySchema,
          title: ticketTitleSchema,
          description: ticketDescriptionSchema,
          priority: prioritySchema
        },
        annotations: WRITE_CREATE_ANNOTATIONS
      },
      async ({ systemKey, title, description, priority }) => {
        const configError = ensureCredentials();
        if (configError) return configError;

        return withAuditLog(
          "create_ticket",
          { systemKey, title: title.substring(0, 50) },
          async () => {
            try {
              const result = await client.createTicket({ systemKey, title, description, priority });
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
        description: "Writes to VCOM: update an existing support ticket.",
        inputSchema: {
          ticketId: idSchema(100).describe("The ID of the ticket to update."),
          status: ticketStatusSchema,
          title: z.string().min(1).max(255).optional().describe("New title (1-255 characters)."),
          description: z
            .string()
            .min(1)
            .max(5000)
            .optional()
            .describe("New description (1-5000 characters).")
        },
        annotations: WRITE_UPDATE_ANNOTATIONS
      },
      async ({ ticketId, status, title, description }) => {
        const configError = ensureCredentials();
        if (configError) return configError;

        return withAuditLog("update_ticket", { ticketId, status }, async () => {
          try {
            const result = await client.updateTicket({ ticketId, status, title, description });
            return jsonResult(result);
          } catch (error) {
            return handleApiError(error, "update_ticket", "update_ticket");
          }
        });
      }
    );
  }
}
