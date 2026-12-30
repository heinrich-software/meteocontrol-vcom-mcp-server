import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { LOCAL_ANNOTATIONS } from "./shared";
import type { ServerOptions } from "../server";
import type { ToolContext } from "./shared";

export function registerUtilityTools(
  server: McpServer,
  ctx: ToolContext,
  _options: ServerOptions
): void {
  const { withAuditLog } = ctx;

  server.registerTool(
    "get_current_time",
    {
      title: "Get current UTC time",
      description:
        "Return the current UTC time. Use it to calculate from and to values when the user asks for relative time ranges such as the last 2 days.",
      inputSchema: z.object({}),
      annotations: LOCAL_ANNOTATIONS
    },
    async () => {
      return withAuditLog("get_current_time", {}, async () => {
        return {
          content: [
            {
              type: "text",
              text: `The current UTC time is: ${new Date().toISOString()}`
            }
          ]
        };
      });
    }
  );
}
