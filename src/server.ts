import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { VcomClient } from "./api/vcomClient";
import { Logger } from "./utils/logger";
import { VERSION } from "./version";
import { createToolContext } from "./tools/shared";
import { registerSystemTools } from "./tools/systems";
import { registerMeasurementTools } from "./tools/measurements";
import { registerDeviceTools } from "./tools/devices";
import { registerAnalyticsTools } from "./tools/analytics";
import { registerAlarmTools } from "./tools/alarms";
import { registerPortfolioTools } from "./tools/portfolio";
import { registerTicketDetailTools } from "./tools/ticketDetails";
import { registerTicketTools } from "./tools/tickets";
import { registerUtilityTools } from "./tools/utility";
import { registerResources } from "./tools/resources";
import { SERVER_INSTRUCTIONS, registerPrompts } from "./prompts";

export interface ServerOptions {
  enableWriteTools: boolean;
}

/**
 * Creates and configures the MCP server, registering all tools and resources
 * against the given VcomClient and Logger instances.
 *
 * @param options.enableWriteTools When true, the ticket write tools
 *   (`create_ticket`, `update_ticket`) are registered. Defaults to false.
 */
export function createServer(
  client: VcomClient,
  logger: Logger,
  options: ServerOptions = { enableWriteTools: false }
): McpServer {
  const server = new McpServer(
    { name: "meteocontrol-vcom", version: VERSION },
    { instructions: SERVER_INSTRUCTIONS }
  );
  const ctx = createToolContext(client, logger);

  registerSystemTools(server, ctx, options);
  registerMeasurementTools(server, ctx, options);
  registerDeviceTools(server, ctx, options);
  registerAnalyticsTools(server, ctx, options);
  registerPortfolioTools(server, ctx, options);
  registerAlarmTools(server, ctx, options);
  registerTicketTools(server, ctx, options);
  registerTicketDetailTools(server, ctx, options);
  registerUtilityTools(server, ctx, options);
  registerResources(server, ctx);
  registerPrompts(server);

  return server;
}
