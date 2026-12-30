import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { HttpError } from "../api/HttpSession";
import { jsonResult } from "../toolResult";
import { numericIdSchema } from "../validation";
import { READ_ONLY_ANNOTATIONS } from "./shared";
import type { VcomClient } from "../api/vcomClient";
import type { CallOptions } from "../api/types";
import type { ServerOptions } from "../server";
import type { ToolContext } from "./shared";

const INCLUDE_PARTS = ["comments", "history", "outage", "yieldLosses"] as const;
type IncludePart = (typeof INCLUDE_PARTS)[number];

const PART_FETCHERS: Record<
  IncludePart,
  (client: VcomClient, ticketId: string, options: CallOptions) => Promise<unknown>
> = {
  comments: (client, id, options) => client.getTicketComments(id, options),
  history: (client, id, options) => client.getTicketHistory(id, options),
  outage: (client, id, options) => client.getTicketOutage(id, options),
  yieldLosses: (client, id, options) => client.getTicketYieldLosses(id, options)
};

function isNotFound(error: unknown): boolean {
  if (error instanceof HttpError) return error.status === 404;
  const response = (error as { response?: { status?: number } } | null)?.response;
  return response?.status === 404;
}

async function fetchOptionalPart(fetcher: () => Promise<unknown>): Promise<unknown> {
  try {
    return await fetcher();
  } catch (error) {
    if (isNotFound(error)) return null;
    throw error;
  }
}

export function registerTicketDetailTools(
  server: McpServer,
  ctx: ToolContext,
  _options: ServerOptions
): void {
  const { client, ensureCredentials, withAuditLog, handleApiError } = ctx;

  server.registerTool(
    "get_ticket",
    {
      title: "Get ticket",
      description:
        "Get one VCOM ticket and, on request, its comments, status/assignee history, outage (start, end, affected power, inverter components) and yield-loss calculation. Ticket IDs come from get_tickets or get_alarms (ticketId). An include part that does not exist for the ticket is returned as null. Ticket texts and comments come from VCOM and are passed on unchanged.",
      inputSchema: z.object({
        ticketId: numericIdSchema("ticketId").describe(
          "The numeric ID of the ticket from get_tickets or get_alarms (digits only)."
        ),
        include: z
          .array(z.enum(INCLUDE_PARTS))
          .max(INCLUDE_PARTS.length)
          .optional()
          .describe(
            "Extra parts to load: comments, history, outage, yieldLosses. Each part is one extra API request; omit for the ticket alone."
          )
      }),
      annotations: READ_ONLY_ANNOTATIONS
    },
    async ({ ticketId, include }, reqCtx) => {
      const configError = ensureCredentials();
      if (configError) return configError;

      const parts = [...new Set(include ?? [])];
      return withAuditLog("get_ticket", { ticketId, include: parts }, async () => {
        try {
          const callOptions = { signal: reqCtx.mcpReq.signal };
          const result: Record<string, unknown> = {
            ticket: await client.getTicket(ticketId, callOptions)
          };
          for (const part of parts) {
            result[part] = await fetchOptionalPart(() =>
              PART_FETCHERS[part](client, ticketId, callOptions)
            );
          }
          return jsonResult(result);
        } catch (error) {
          return handleApiError(error, "get_ticket", "get_ticket");
        }
      });
    }
  );

  server.registerTool(
    "get_ticket_causes",
    {
      title: "List ticket causes",
      description:
        "List ticket cause values known to VCOM. Takes no input; use these values for the cause field of create_ticket and update_ticket when write tools are enabled.",
      inputSchema: z.object({}),
      annotations: READ_ONLY_ANNOTATIONS
    },
    async (_args, reqCtx) => {
      const configError = ensureCredentials();
      if (configError) return configError;

      return withAuditLog("get_ticket_causes", {}, async () => {
        try {
          const causes = await client.getTicketCauses({ signal: reqCtx.mcpReq.signal });
          return jsonResult(causes);
        } catch (error) {
          return handleApiError(error, "get_ticket_causes", "get_ticket_causes");
        }
      });
    }
  );
}
