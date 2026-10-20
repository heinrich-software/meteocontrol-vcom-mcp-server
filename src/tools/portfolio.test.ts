import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer } from "../server";
import { VcomClient } from "../api/vcomClient";
import { Logger } from "../utils/logger";

const CALL_OPTIONS = { signal: expect.any(AbortSignal) };

async function setup(mockClient: Partial<VcomClient>) {
  const logger = new Logger({ level: "error", enableAudit: false });
  const server = createServer(mockClient as VcomClient, logger);
  const client = new Client({ name: "test", version: "0.0.0" });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(st), client.connect(ct)]);
  return client;
}

const textOf = (result: Record<string, unknown>) =>
  (result.content as Array<{ text: string }>)[0].text;

describe("portfolio tools", () => {
  let consoleErrorSpy: jest.SpyInstance;

  beforeEach(() => {
    process.env.METEOCONTROL_API_KEY = "test-key";
    process.env.METEOCONTROL_USERNAME = "test-user";
    process.env.METEOCONTROL_PASSWORD = "test-pass";
    consoleErrorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    consoleErrorSpy.mockRestore();
  });

  describe("get_portfolio_abbreviations", () => {
    it("returns the client response unchanged", async () => {
      const data = [{ abbreviationId: "E_Z_EVU", description: "Energy meter" }];
      const getPortfolioAbbreviations = jest.fn().mockResolvedValue(data);
      const client = await setup({ getPortfolioAbbreviations });

      const result = await client.callTool({ name: "get_portfolio_abbreviations", arguments: {} });

      expect(result.isError).toBeFalsy();
      expect(JSON.parse(textOf(result))).toEqual(data);
      expect(getPortfolioAbbreviations).toHaveBeenCalledWith(CALL_OPTIONS);
    });

    it("reports missing credentials before any request", async () => {
      delete process.env.METEOCONTROL_API_KEY;
      const getPortfolioAbbreviations = jest.fn();
      const client = await setup({ getPortfolioAbbreviations });
      const result = await client.callTool({ name: "get_portfolio_abbreviations", arguments: {} });
      expect(result.isError).toBe(true);
      expect(textOf(result)).toContain("METEOCONTROL_API_KEY");
      expect(getPortfolioAbbreviations).not.toHaveBeenCalled();
    });

    it("maps API errors to a tool error", async () => {
      const getPortfolioAbbreviations = jest.fn().mockRejectedValue(new Error("boom"));
      const client = await setup({ getPortfolioAbbreviations });
      const result = await client.callTool({ name: "get_portfolio_abbreviations", arguments: {} });
      expect(result.isError).toBe(true);
      expect(textOf(result)).toContain("get_portfolio_abbreviations");
    });
  });

  describe("get_portfolio_measurements", () => {
    const base = { abbreviations: ["E_Z_EVU", "G_M0"], from: "2026-02-01", to: "2026-02-02" };

    it("passes two abbreviations to the client and returns the response unchanged", async () => {
      const data = [{ systemKey: "ABCDE", E_Z_EVU: [{ timestamp: "t", value: "52.182" }] }];
      const getPortfolioMeasurements = jest.fn().mockResolvedValue(data);
      const client = await setup({ getPortfolioMeasurements });

      const result = await client.callTool({
        name: "get_portfolio_measurements",
        arguments: { ...base, resolution: "month" }
      });

      expect(result.isError).toBeFalsy();
      expect(JSON.parse(textOf(result))).toEqual(data);
      expect(getPortfolioMeasurements).toHaveBeenCalledWith(
        { ...base, resolution: "month" },
        CALL_OPTIONS
      );
    });

    it.each([
      ["6 abbreviations", { abbreviations: ["A", "B", "C", "D", "E", "F"] }],
      ["no abbreviations", { abbreviations: [] }],
      ["a path-like abbreviation", { abbreviations: ["../x"] }],
      ["an invalid date", { from: "2026-13-01" }],
      ["an unknown resolution", { resolution: "interval" }]
    ])("rejects %s", async (_label, override) => {
      const getPortfolioMeasurements = jest.fn();
      const client = await setup({ getPortfolioMeasurements });
      const result = await client.callTool({
        name: "get_portfolio_measurements",
        arguments: { ...base, ...override }
      });
      expect(result.isError).toBe(true);
      expect(getPortfolioMeasurements).not.toHaveBeenCalled();
    });

    it("rejects from after to", async () => {
      const getPortfolioMeasurements = jest.fn();
      const client = await setup({ getPortfolioMeasurements });
      const result = await client.callTool({
        name: "get_portfolio_measurements",
        arguments: { ...base, from: "2026-02-03" }
      });
      expect(result.isError).toBe(true);
      expect(textOf(result)).toBe("Invalid range: from must not be after to.");
      expect(getPortfolioMeasurements).not.toHaveBeenCalled();
    });

    it.each([
      [undefined, "2026-06-01", "60 days"],
      ["day", "2026-06-01", "60 days"],
      ["month", "2027-03-01", "1 year"]
    ])("limits the span for resolution %s", async (resolution, to, label) => {
      const getPortfolioMeasurements = jest.fn().mockResolvedValue([]);
      const client = await setup({ getPortfolioMeasurements });
      const result = await client.callTool({
        name: "get_portfolio_measurements",
        arguments: { ...base, to, resolution }
      });
      expect(result.isError).toBe(true);
      expect(textOf(result)).toContain(`is ${label}`);
      expect(getPortfolioMeasurements).not.toHaveBeenCalled();
    });

    it("allows any span for year resolution", async () => {
      const getPortfolioMeasurements = jest.fn().mockResolvedValue([]);
      const client = await setup({ getPortfolioMeasurements });
      const result = await client.callTool({
        name: "get_portfolio_measurements",
        arguments: { ...base, to: "2030-01-01", resolution: "year" }
      });
      expect(result.isError).toBeFalsy();
      expect(getPortfolioMeasurements).toHaveBeenCalledTimes(1);
    });

    it("reports missing credentials before any request", async () => {
      delete process.env.METEOCONTROL_USERNAME;
      const getPortfolioMeasurements = jest.fn();
      const client = await setup({ getPortfolioMeasurements });
      const result = await client.callTool({
        name: "get_portfolio_measurements",
        arguments: base
      });
      expect(result.isError).toBe(true);
      expect(textOf(result)).toContain("METEOCONTROL_USERNAME");
      expect(getPortfolioMeasurements).not.toHaveBeenCalled();
    });

    it("maps API errors to a tool error", async () => {
      const getPortfolioMeasurements = jest.fn().mockRejectedValue(new Error("boom"));
      const client = await setup({ getPortfolioMeasurements });
      const result = await client.callTool({
        name: "get_portfolio_measurements",
        arguments: base
      });
      expect(result.isError).toBe(true);
      expect(textOf(result)).toContain("get_portfolio_measurements");
    });

    it("describes the portfolio-wide use and the string values", async () => {
      const client = await setup({});
      const { tools } = await client.listTools();
      const description = tools.find((t) => t.name === "get_portfolio_measurements")?.description;
      expect(description).toContain("get_portfolio_abbreviations");
      expect(description).toContain("get_measurements");
      expect(description).toContain("strings");
    });
  });
});
