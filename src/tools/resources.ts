import { McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import { sanitizeErrorMessage } from "../utils/logger";
import { resourceContent } from "../toolResult";
import { systemKeySchema } from "../validation";
import type { ToolContext } from "./shared";

export function registerResources(server: McpServer, ctx: ToolContext): void {
  const { client, logger, ensureCredentials } = ctx;

  // Resource: vcom://systems
  server.resource("systems", "vcom://systems", async (uri: { href: string }, extra) => {
    const configError = ensureCredentials();
    if (configError) {
      return {
        contents: [
          {
            uri: uri.href,
            text: (configError.content[0] as { text: string }).text,
            mimeType: "text/plain"
          }
        ]
      };
    }

    logger.audit({
      type: "RESOURCE_ACCESS",
      resource: "vcom://systems",
      status: "started"
    });

    const timer = logger.startTimer();

    try {
      const systems = await client.getSystems({ signal: extra.signal });

      logger.audit({
        type: "RESOURCE_ACCESS",
        resource: "vcom://systems",
        status: "success",
        duration: timer()
      });

      return {
        contents: [
          {
            uri: uri.href,
            ...resourceContent(systems)
          }
        ]
      };
    } catch (error) {
      logger.audit({
        type: "RESOURCE_ACCESS",
        resource: "vcom://systems",
        status: "error",
        duration: timer(),
        error: sanitizeErrorMessage(error)
      });
      throw new Error(`Failed to read systems resource: ${sanitizeErrorMessage(error)}`);
    }
  });

  // Resource: vcom://systems/{systemKey}/technical-data
  server.resource(
    "technical-data",
    new ResourceTemplate("vcom://systems/{systemKey}/technical-data", { list: undefined }),
    async (uri: URL, variables: Record<string, string | string[]>, extra) => {
      const configError = ensureCredentials();
      if (configError) {
        return {
          contents: [
            {
              uri: uri.href,
              text: (configError.content[0] as { text: string }).text,
              mimeType: "text/plain"
            }
          ]
        };
      }

      const parsedKey = systemKeySchema.safeParse(variables.systemKey);
      if (!parsedKey.success) {
        throw new Error(
          "Invalid systemKey: must be 1-100 characters of letters, digits, '.', '_' or '-'."
        );
      }
      const systemKey = parsedKey.data;
      const resourceUri = `vcom://systems/${systemKey}/technical-data`;

      logger.audit({
        type: "RESOURCE_ACCESS",
        resource: resourceUri,
        params: { systemKey: "[REDACTED]" },
        status: "started"
      });

      const timer = logger.startTimer();

      try {
        const data = await client.getTechnicalData(systemKey, { signal: extra.signal });

        logger.audit({
          type: "RESOURCE_ACCESS",
          resource: resourceUri,
          status: "success",
          duration: timer()
        });

        return {
          contents: [
            {
              uri: uri.href,
              ...resourceContent(data)
            }
          ]
        };
      } catch (error) {
        logger.audit({
          type: "RESOURCE_ACCESS",
          resource: resourceUri,
          status: "error",
          duration: timer(),
          error: sanitizeErrorMessage(error)
        });
        throw new Error(`Failed to read technical data resource: ${sanitizeErrorMessage(error)}`);
      }
    }
  );
}
