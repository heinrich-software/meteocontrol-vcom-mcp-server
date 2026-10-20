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

describe("alarm tools", () => {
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

  describe("get_alarms", () => {
    it("works without any filter and returns the response unchanged", async () => {
      const data = [{ id: 1, alarmType: "total-outage", status: "open" }];
      const getAlarms = jest.fn().mockResolvedValue(data);
      const client = await setup({ getAlarms });

      const result = await client.callTool({ name: "get_alarms", arguments: {} });

      expect(result.isError).toBeFalsy();
      expect(JSON.parse(textOf(result))).toEqual(data);
      expect(getAlarms).toHaveBeenCalledWith({}, CALL_OPTIONS);
    });

    it("passes all filters to the client", async () => {
      const getAlarms = jest.fn().mockResolvedValue([]);
      const client = await setup({ getAlarms });
      const args = {
        systemKey: ["ABC12", "XYZ99"],
        status: ["open", "closed"],
        severity: ["critical"],
        alarmType: ["total-outage"],
        componentType: ["inverter"],
        ticketIds: ["123"],
        createdFrom: "2026-01-01T00:00:00Z",
        createdTo: "2026-01-31T23:59:59Z",
        lastChangedFrom: "2026-02-01T00:00:00Z",
        lastChangedTo: "2026-02-28T23:59:59Z",
        startedFrom: "2026-03-01T00:00:00Z",
        startedTo: "2026-03-31T23:59:59Z"
      };

      const result = await client.callTool({ name: "get_alarms", arguments: args });

      expect(result.isError).toBeFalsy();
      expect(getAlarms).toHaveBeenCalledWith(args, CALL_OPTIONS);
    });

    it.each([
      ["an empty systemKey array", { systemKey: [] }],
      ["21 system keys", { systemKey: Array.from({ length: 21 }, (_, i) => `S${i}`) }],
      ["a path-like systemKey", { systemKey: ["../x"] }],
      ["an unknown status", { status: ["deleted"] }],
      ["too many statuses", { status: ["open", "closed", "open"] }],
      ["duplicate statuses", { status: ["open", "open"] }],
      ["duplicate severities", { severity: ["high", "high"] }],
      ["too many severities", { severity: ["normal", "high", "critical", "normal"] }],
      ["an unknown severity", { severity: ["low"] }],
      ["an empty alarmType", { alarmType: [""] }],
      ["a 51-character alarmType", { alarmType: ["a".repeat(51)] }],
      ["21 component types", { componentType: Array.from({ length: 21 }, (_, i) => `c${i}`) }],
      ["a non-numeric ticket ID", { ticketIds: ["12a"] }],
      ["21 ticket IDs", { ticketIds: Array.from({ length: 21 }, (_, i) => String(i + 1)) }],
      ["a date without time", { startedFrom: "2026-03-01" }]
    ])("rejects %s", async (_label, args) => {
      const getAlarms = jest.fn();
      const client = await setup({ getAlarms });

      const result = await client.callTool({ name: "get_alarms", arguments: args });

      expect(result.isError).toBe(true);
      expect(getAlarms).not.toHaveBeenCalled();
    });

    it.each([
      ["createdFrom", "createdTo", "createdFrom", "createdTo"],
      ["lastChangedFrom", "lastChangedTo", "lastChangedFrom", "lastChangedTo"],
      ["startedFrom", "startedTo", "startedFrom", "startedTo"]
    ])("rejects %s after %s", async (fromKey, toKey, fromName, toName) => {
      const getAlarms = jest.fn();
      const client = await setup({ getAlarms });

      const result = await client.callTool({
        name: "get_alarms",
        arguments: { [fromKey]: "2026-02-02T00:00:00Z", [toKey]: "2026-02-01T00:00:00Z" }
      });

      expect(result.isError).toBe(true);
      expect(textOf(result)).toBe(`Invalid range: ${fromName} must not be after ${toName}.`);
      expect(getAlarms).not.toHaveBeenCalled();
    });

    it("reports missing credentials before any request", async () => {
      delete process.env.METEOCONTROL_API_KEY;
      const getAlarms = jest.fn();
      const client = await setup({ getAlarms });

      const result = await client.callTool({ name: "get_alarms", arguments: {} });

      expect(result.isError).toBe(true);
      expect(textOf(result)).toContain("METEOCONTROL_API_KEY");
      expect(getAlarms).not.toHaveBeenCalled();
    });

    it("maps API errors to a tool error", async () => {
      const getAlarms = jest.fn().mockRejectedValue(new Error("boom"));
      const client = await setup({ getAlarms });

      const result = await client.callTool({ name: "get_alarms", arguments: {} });

      expect(result.isError).toBe(true);
      expect(textOf(result)).toContain("get_alarms");
    });

    it("documents the 1000-alarm limit and the ID sources", async () => {
      const client = await setup({});
      const { tools } = await client.listTools();
      const description = tools.find((tool) => tool.name === "get_alarms")?.description ?? "";

      expect(description).toContain("1000");
      expect(description).toContain("get_systems");
      expect(description).toContain("get_tickets");
    });
  });

  describe("get_alarm", () => {
    it("requests one alarm by numeric ID", async () => {
      const data = { id: 789, status: "closed" };
      const getAlarm = jest.fn().mockResolvedValue(data);
      const client = await setup({ getAlarm });

      const result = await client.callTool({ name: "get_alarm", arguments: { alarmId: "789" } });

      expect(result.isError).toBeFalsy();
      expect(JSON.parse(textOf(result))).toEqual(data);
      expect(getAlarm).toHaveBeenCalledWith("789", CALL_OPTIONS);
    });

    it.each([["12a"], ["../1"], [""], ["1".repeat(21)]])(
      "rejects the alarm ID %j",
      async (alarmId) => {
        const getAlarm = jest.fn();
        const client = await setup({ getAlarm });

        const result = await client.callTool({ name: "get_alarm", arguments: { alarmId } });

        expect(result.isError).toBe(true);
        expect(getAlarm).not.toHaveBeenCalled();
      }
    );

    it("reports missing credentials before any request", async () => {
      delete process.env.METEOCONTROL_API_KEY;
      const getAlarm = jest.fn();
      const client = await setup({ getAlarm });

      const result = await client.callTool({ name: "get_alarm", arguments: { alarmId: "1" } });

      expect(result.isError).toBe(true);
      expect(getAlarm).not.toHaveBeenCalled();
    });

    it("maps API errors to a tool error", async () => {
      const getAlarm = jest.fn().mockRejectedValue(new Error("boom"));
      const client = await setup({ getAlarm });

      const result = await client.callTool({ name: "get_alarm", arguments: { alarmId: "1" } });

      expect(result.isError).toBe(true);
      expect(textOf(result)).toContain("get_alarm");
    });
  });
});
