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

describe("analytics tools", () => {
  beforeEach(() => {
    process.env.METEOCONTROL_API_KEY = "test-key";
    process.env.METEOCONTROL_USERNAME = "test-user";
    process.env.METEOCONTROL_PASSWORD = "test-pass";
  });

  describe("get_simulation", () => {
    const base = { systemKey: "ABC123", from: "2026-02-01", to: "2026-02-02" };

    it("passes parameters to the client, including considerPowerControl=false", async () => {
      const getSimulation = jest.fn().mockResolvedValue({ data: [] });
      const client = await setup({ getSimulation });

      const result = await client.callTool({
        name: "get_simulation",
        arguments: { ...base, resolution: "day", considerPowerControl: false }
      });

      expect(result.isError).toBeFalsy();
      expect(getSimulation).toHaveBeenCalledWith(
        { ...base, resolution: "day", considerPowerControl: false },
        CALL_OPTIONS
      );
    });

    it("rejects an unknown resolution", async () => {
      const getSimulation = jest.fn();
      const client = await setup({ getSimulation });
      const result = await client.callTool({
        name: "get_simulation",
        arguments: { ...base, resolution: "hour" }
      });
      expect(result.isError).toBe(true);
      expect(getSimulation).not.toHaveBeenCalled();
    });

    it("rejects from after to", async () => {
      const getSimulation = jest.fn();
      const client = await setup({ getSimulation });
      const result = await client.callTool({
        name: "get_simulation",
        arguments: { ...base, from: "2026-02-03" }
      });
      expect(result.isError).toBe(true);
      expect(textOf(result)).toBe("Invalid range: from must not be after to.");
      expect(getSimulation).not.toHaveBeenCalled();
    });

    it.each([
      [undefined, "2026-04-01", "31 days"],
      ["interval", "2026-04-01", "31 days"],
      ["day", "2026-06-01", "60 days"],
      ["month", "2027-03-01", "1 year"]
    ])("limits the span for resolution %s", async (resolution, to, label) => {
      const getSimulation = jest.fn().mockResolvedValue({});
      const client = await setup({ getSimulation });
      const result = await client.callTool({
        name: "get_simulation",
        arguments: { ...base, to, resolution }
      });
      expect(result.isError).toBe(true);
      expect(textOf(result)).toContain(`is ${label}`);
      expect(getSimulation).not.toHaveBeenCalled();
    });

    it("allows any span for year resolution", async () => {
      const getSimulation = jest.fn().mockResolvedValue({});
      const client = await setup({ getSimulation });
      const result = await client.callTool({
        name: "get_simulation",
        arguments: { ...base, to: "2030-01-01", resolution: "year" }
      });
      expect(result.isError).toBeFalsy();
      expect(getSimulation).toHaveBeenCalledTimes(1);
    });

    it("reports missing credentials before any request", async () => {
      delete process.env.METEOCONTROL_PASSWORD;
      const getSimulation = jest.fn();
      const client = await setup({ getSimulation });
      const result = await client.callTool({ name: "get_simulation", arguments: base });
      expect(result.isError).toBe(true);
      expect(textOf(result)).toContain("METEOCONTROL_PASSWORD");
      expect(getSimulation).not.toHaveBeenCalled();
    });
  });

  describe("get_inverter_pr", () => {
    const base = {
      systemKey: "ABC123",
      from: "2026-02-01",
      to: "2026-02-03",
      deviceIds: ["Id12345.1", "Id12345.2"]
    };

    it("passes parameters to the client", async () => {
      const getInverterPr = jest.fn().mockResolvedValue({ data: {} });
      const client = await setup({ getInverterPr });

      const result = await client.callTool({
        name: "get_inverter_pr",
        arguments: { ...base, resolution: "month" }
      });

      expect(result.isError).toBeFalsy();
      expect(getInverterPr).toHaveBeenCalledWith({ ...base, resolution: "month" }, CALL_OPTIONS);
    });

    it.each([
      ["a datetime from", { from: "2026-02-01T00:00:00Z" }],
      ["a datetime to", { to: "2026-02-03T00:00:00Z" }],
      ["11 device ids", { deviceIds: Array.from({ length: 11 }, (_, i) => `D${i}`) }],
      ["no device ids", { deviceIds: [] }],
      ["a path-like device id", { deviceIds: ["../x"] }],
      ["an hour resolution", { resolution: "hour" }]
    ])("rejects %s", async (_label, override) => {
      const getInverterPr = jest.fn();
      const client = await setup({ getInverterPr });
      const result = await client.callTool({
        name: "get_inverter_pr",
        arguments: { ...base, ...override }
      });
      expect(result.isError).toBe(true);
      expect(getInverterPr).not.toHaveBeenCalled();
    });

    it("rejects from after to", async () => {
      const getInverterPr = jest.fn();
      const client = await setup({ getInverterPr });
      const result = await client.callTool({
        name: "get_inverter_pr",
        arguments: { ...base, from: "2026-02-05" }
      });
      expect(result.isError).toBe(true);
      expect(textOf(result)).toBe("Invalid range: from must not be after to.");
    });

    it.each([
      [undefined, "2026-04-15", "60 days"],
      ["day", "2026-04-15", "60 days"],
      ["month", "2027-03-01", "1 year"]
    ])("limits the span for resolution %s", async (resolution, to, label) => {
      const getInverterPr = jest.fn();
      const client = await setup({ getInverterPr });
      const result = await client.callTool({
        name: "get_inverter_pr",
        arguments: { ...base, to, resolution }
      });
      expect(result.isError).toBe(true);
      expect(textOf(result)).toContain(`is ${label}`);
      expect(textOf(result)).toContain(
        resolution === "month" ? "Split the range." : "use a coarser resolution"
      );
      if (resolution === "month") expect(textOf(result)).not.toContain("coarser");
      expect(getInverterPr).not.toHaveBeenCalled();
    });

    it("accepts exactly 60 days for day resolution", async () => {
      const getInverterPr = jest.fn().mockResolvedValue({});
      const client = await setup({ getInverterPr });
      const result = await client.callTool({
        name: "get_inverter_pr",
        arguments: { ...base, to: "2026-04-02", resolution: "day" }
      });
      expect(result.isError).toBeFalsy();
      expect(getInverterPr).toHaveBeenCalledTimes(1);
    });

    it("accepts the maximum of 10 device ids", async () => {
      const getInverterPr = jest.fn().mockResolvedValue({});
      const client = await setup({ getInverterPr });
      const deviceIds = Array.from({ length: 10 }, (_, i) => `D${i}`);
      const result = await client.callTool({
        name: "get_inverter_pr",
        arguments: { ...base, deviceIds }
      });
      expect(result.isError).toBeFalsy();
      expect(getInverterPr).toHaveBeenCalledTimes(1);
    });

    it("explains where device IDs come from", async () => {
      const client = await setup({});
      const { tools } = await client.listTools();
      const tool = tools.find((t) => t.name === "get_inverter_pr");
      expect(tool?.description).toContain("get_devices");
      expect(tool?.description).toContain('"inverters"');
    });
  });

  describe("get_kpi_targets", () => {
    it.each(["pr", "availability"])("passes kind %s to the client", async (kind) => {
      const getKpiTargets = jest.fn().mockResolvedValue({ data: [85, 86] });
      const client = await setup({ getKpiTargets });

      const result = await client.callTool({
        name: "get_kpi_targets",
        arguments: { systemKey: "ABC123", kind }
      });

      expect(result.isError).toBeFalsy();
      expect(getKpiTargets).toHaveBeenCalledWith({ systemKey: "ABC123", kind }, CALL_OPTIONS);
    });

    it("rejects an unknown kind", async () => {
      const getKpiTargets = jest.fn();
      const client = await setup({ getKpiTargets });
      const result = await client.callTool({
        name: "get_kpi_targets",
        arguments: { systemKey: "ABC123", kind: "yield" }
      });
      expect(result.isError).toBe(true);
      expect(getKpiTargets).not.toHaveBeenCalled();
    });

    it("maps a 403 to the safe error text", async () => {
      const consoleErrorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      const getKpiTargets = jest.fn().mockRejectedValue({ response: { status: 403 } });
      const client = await setup({ getKpiTargets });
      const result = await client.callTool({
        name: "get_kpi_targets",
        arguments: { systemKey: "ABC123", kind: "pr" }
      });
      expect(result.isError).toBe(true);
      expect(textOf(result)).toContain("Error in get_kpi_targets");
      expect(textOf(result)).toContain("Access denied");
      consoleErrorSpy.mockRestore();
    });

    it("describes the 12 monthly targets and where to compare them", async () => {
      const client = await setup({});
      const { tools } = await client.listTools();
      const description = tools.find((t) => t.name === "get_kpi_targets")?.description;
      expect(description).toContain("12 monthly");
      expect(description).toContain("get_measurements");
      expect(description).toContain("get_systems");
    });
  });

  describe("get_environmental_savings", () => {
    const base = { systemKey: "ABC123", kind: "co2" };

    it("passes range and resolution to the client", async () => {
      const getEnvironmentalSavings = jest.fn().mockResolvedValue({ data: [] });
      const client = await setup({ getEnvironmentalSavings });
      const args = { ...base, from: "2026-01-01", to: "2026-03-01", resolution: "month" };

      const result = await client.callTool({ name: "get_environmental_savings", arguments: args });

      expect(result.isError).toBeFalsy();
      expect(getEnvironmentalSavings).toHaveBeenCalledWith(args, CALL_OPTIONS);
    });

    it.each(["co2", "tree"])("calls %s without a range for the lifetime value", async (kind) => {
      const getEnvironmentalSavings = jest.fn().mockResolvedValue({ data: [] });
      const client = await setup({ getEnvironmentalSavings });

      const result = await client.callTool({
        name: "get_environmental_savings",
        arguments: { systemKey: "ABC123", kind }
      });

      expect(result.isError).toBeFalsy();
      expect(getEnvironmentalSavings).toHaveBeenCalledWith(
        { systemKey: "ABC123", kind },
        CALL_OPTIONS
      );
    });

    it.each([
      ["only from", { from: "2026-01-01" }],
      ["only to", { to: "2026-01-01" }]
    ])("rejects %s", async (_label, range) => {
      const getEnvironmentalSavings = jest.fn();
      const client = await setup({ getEnvironmentalSavings });
      const result = await client.callTool({
        name: "get_environmental_savings",
        arguments: { ...base, ...range }
      });
      expect(result.isError).toBe(true);
      expect(textOf(result)).toBe("Provide both from and to, or neither.");
      expect(getEnvironmentalSavings).not.toHaveBeenCalled();
    });

    it("rejects a resolution without from and to", async () => {
      const getEnvironmentalSavings = jest.fn();
      const client = await setup({ getEnvironmentalSavings });
      const result = await client.callTool({
        name: "get_environmental_savings",
        arguments: { ...base, resolution: "day" }
      });
      expect(result.isError).toBe(true);
      expect(textOf(result)).toBe(
        "resolution requires from and to. Provide both or omit resolution."
      );
      expect(getEnvironmentalSavings).not.toHaveBeenCalled();
    });

    it("rejects from after to", async () => {
      const getEnvironmentalSavings = jest.fn();
      const client = await setup({ getEnvironmentalSavings });
      const result = await client.callTool({
        name: "get_environmental_savings",
        arguments: { ...base, from: "2026-02-03", to: "2026-02-01" }
      });
      expect(result.isError).toBe(true);
      expect(textOf(result)).toBe("Invalid range: from must not be after to.");
      expect(getEnvironmentalSavings).not.toHaveBeenCalled();
    });

    it.each([
      ["an unknown kind", { kind: "nox" }],
      ["an hour resolution", { from: "2026-01-01", to: "2026-01-02", resolution: "hour" }]
    ])("rejects %s", async (_label, override) => {
      const getEnvironmentalSavings = jest.fn();
      const client = await setup({ getEnvironmentalSavings });
      const result = await client.callTool({
        name: "get_environmental_savings",
        arguments: { ...base, ...override }
      });
      expect(result.isError).toBe(true);
      expect(getEnvironmentalSavings).not.toHaveBeenCalled();
    });

    it("reports missing credentials before any request", async () => {
      delete process.env.METEOCONTROL_PASSWORD;
      const getEnvironmentalSavings = jest.fn();
      const client = await setup({ getEnvironmentalSavings });
      const result = await client.callTool({ name: "get_environmental_savings", arguments: base });
      expect(result.isError).toBe(true);
      expect(textOf(result)).toContain("METEOCONTROL_PASSWORD");
      expect(getEnvironmentalSavings).not.toHaveBeenCalled();
    });

    it("explains units and the lifetime value", async () => {
      const client = await setup({});
      const { tools } = await client.listTools();
      const description = tools.find((t) => t.name === "get_environmental_savings")?.description;
      expect(description).toContain("kg");
      expect(description).toContain("tree");
      expect(description).toContain("lifetime");
    });
  });

  describe("get_yield_projection", () => {
    const base = { systemKey: "ABC123", from: "2026-10-01", to: "2026-12-31" };

    it.each(["forecast", "alternative"])("passes kind %s to the client", async (kind) => {
      const getYieldProjection = jest.fn().mockResolvedValue({ data: [] });
      const client = await setup({ getYieldProjection });

      const result = await client.callTool({
        name: "get_yield_projection",
        arguments: { ...base, kind }
      });

      expect(result.isError).toBeFalsy();
      expect(getYieldProjection).toHaveBeenCalledWith({ ...base, kind }, CALL_OPTIONS);
    });

    it("rejects from after to", async () => {
      const getYieldProjection = jest.fn();
      const client = await setup({ getYieldProjection });
      const result = await client.callTool({
        name: "get_yield_projection",
        arguments: { ...base, kind: "forecast", from: "2027-01-01" }
      });
      expect(result.isError).toBe(true);
      expect(textOf(result)).toBe("Invalid range: from must not be after to.");
      expect(getYieldProjection).not.toHaveBeenCalled();
    });

    it.each([
      ["a missing from", { from: undefined }],
      ["a missing to", { to: undefined }],
      ["an unknown kind", { kind: "other" }]
    ])("rejects %s", async (_label, override) => {
      const getYieldProjection = jest.fn();
      const client = await setup({ getYieldProjection });
      const result = await client.callTool({
        name: "get_yield_projection",
        arguments: { ...base, kind: "forecast", ...override }
      });
      expect(result.isError).toBe(true);
      expect(getYieldProjection).not.toHaveBeenCalled();
    });

    it("describes monthly specific energy yield and the fixed resolution", async () => {
      const client = await setup({});
      const { tools } = await client.listTools();
      const description = tools.find((t) => t.name === "get_yield_projection")?.description;
      expect(description).toContain("specific energy yield");
      expect(description).toContain("month");
    });
  });
});
