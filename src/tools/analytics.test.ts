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
});
