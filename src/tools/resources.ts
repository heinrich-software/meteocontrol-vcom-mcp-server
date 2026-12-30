import { McpServer, ResourceTemplate } from "@modelcontextprotocol/server";
import { sanitizeErrorCause } from "../utils/logger";
import { resourceContent } from "../toolResult";
import { systemKeySchema } from "../validation";
import { mapApiError } from "./shared";
import type { ToolContext } from "./shared";

const TECHNICAL_DATA_TEMPLATE_URI = "vcom://systems/{systemKey}/technical-data";

function throwSanitizedError(message: string, cause: unknown): never {
  throw new Error(message, { cause: sanitizeErrorCause(cause) });
}

export function registerResources(server: McpServer, ctx: ToolContext): void {
  const { client, logger, ensureCredentials } = ctx;

  server.registerResource(
    "systems",
    "vcom://systems",
    { title: "VCOM Systems", mimeType: "application/json" },
    async (uri, reqCtx) => {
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
        const systems = await client.getSystems({ signal: reqCtx.mcpReq.signal });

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
        const { message } = mapApiError(error);
        logger.audit({
          type: "RESOURCE_ACCESS",
          resource: "vcom://systems",
          status: "error",
          duration: timer(),
          error: message
        });
        throwSanitizedError(`Failed to read systems resource: ${message}`, error);
      }
    }
  );

  server.registerResource(
    "technical-data",
    new ResourceTemplate(TECHNICAL_DATA_TEMPLATE_URI, { list: undefined }),
    { title: "System Technical Data", mimeType: "application/json" },
    async (uri, variables, reqCtx) => {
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

      logger.audit({
        type: "RESOURCE_ACCESS",
        resource: TECHNICAL_DATA_TEMPLATE_URI,
        params: { systemKey: "[REDACTED]" },
        status: "started"
      });

      const timer = logger.startTimer();

      try {
        const data = await client.getTechnicalData(systemKey, { signal: reqCtx.mcpReq.signal });

        logger.audit({
          type: "RESOURCE_ACCESS",
          resource: TECHNICAL_DATA_TEMPLATE_URI,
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
        const { message } = mapApiError(error);
        logger.audit({
          type: "RESOURCE_ACCESS",
          resource: TECHNICAL_DATA_TEMPLATE_URI,
          status: "error",
          duration: timer(),
          error: message
        });
        throwSanitizedError(`Failed to read technical data resource: ${message}`, error);
      }
    }
  );
}
