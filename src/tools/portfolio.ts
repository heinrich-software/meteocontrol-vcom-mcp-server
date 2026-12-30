import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { jsonResult } from "../toolResult";
import {
  MAX_SPAN,
  abbreviationsPerCallSchema,
  calculationResolutionSchema,
  dateSchema
} from "../validation";
import { READ_ONLY_ANNOTATIONS, spanErrorResult } from "./shared";
import type { ServerOptions } from "../server";
import type { ToolContext } from "./shared";

export function registerPortfolioTools(
  server: McpServer,
  ctx: ToolContext,
  _options: ServerOptions
): void {
  const { client, ensureCredentials, withAuditLog, handleApiError, rangeError } = ctx;

  server.registerTool(
    "get_portfolio_abbreviations",
    {
      title: "List portfolio abbreviations",
      description:
        "List the system-level measurement abbreviation IDs available across the whole portfolio. Takes no input; use the IDs in get_portfolio_measurements.",
      inputSchema: z.object({}),
      annotations: READ_ONLY_ANNOTATIONS
    },
    async (_args, reqCtx) => {
      const configError = ensureCredentials();
      if (configError) return configError;

      return withAuditLog("get_portfolio_abbreviations", {}, async () => {
        try {
          const data = await client.getPortfolioAbbreviations({ signal: reqCtx.mcpReq.signal });
          return jsonResult(data);
        } catch (error) {
          return handleApiError(
            error,
            "get_portfolio_abbreviations",
            "get_portfolio_abbreviations"
          );
        }
      });
    }
  );

  server.registerTool(
    "get_portfolio_measurements",
    {
      title: "Get portfolio measurements",
      description:
        'Get measurements of the selected abbreviations for every system the VCOM user can access, grouped by systemKey. Use it for rankings and comparisons instead of calling get_measurements per system. Get abbreviation IDs from get_portfolio_abbreviations; at most 5 per call. Values may be strings (for example "52.182"). Max span 60 days (day) or 1 year (month); unlimited for year.',
      inputSchema: z.object({
        abbreviations: abbreviationsPerCallSchema.describe(
          "1–5 abbreviation IDs from get_portfolio_abbreviations."
        ),
        from: dateSchema.describe("Start date/time in YYYY-MM-DD or ISO 8601 format."),
        to: dateSchema.describe("End date/time in YYYY-MM-DD or ISO 8601 format."),
        resolution: calculationResolutionSchema
          .optional()
          .describe("Data resolution: day, month or year. Defaults to day.")
      }),
      annotations: READ_ONLY_ANNOTATIONS
    },
    async ({ abbreviations, from, to, resolution }, reqCtx) => {
      const configError = ensureCredentials();
      if (configError) return configError;
      const invalidRange = rangeError("from", "to", from, to);
      if (invalidRange) return invalidRange;
      const effectiveResolution = resolution ?? "day";
      const tooLong = spanErrorResult(from, to, MAX_SPAN[effectiveResolution], effectiveResolution);
      if (tooLong) return tooLong;

      const params = { abbreviations, from, to, resolution };
      return withAuditLog("get_portfolio_measurements", params, async () => {
        try {
          const data = await client.getPortfolioMeasurements(params, {
            signal: reqCtx.mcpReq.signal
          });
          return jsonResult(data);
        } catch (error) {
          return handleApiError(error, "get_portfolio_measurements", "get_portfolio_measurements");
        }
      });
    }
  );
}
