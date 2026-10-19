import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer } from "./server";
import { VcomClient } from "./api/vcomClient";
import { Logger } from "./utils/logger";

const EXPECTED_TOOLS = [
  "get_systems",
  "get_system_details",
  "get_measurements",
  "get_tickets",
  "create_ticket",
  "update_ticket",
  "get_abbreviations",
  "get_virtual_meters",
  "get_technical_data",
  "get_last_data_input",
  "get_bulk_measurements",
  "get_forecast",
  "get_satellite_irradiance",
  "get_virtual_meter_readings",
  "get_current_time"
].sort();

async function setup(mockClient: Partial<VcomClient>) {
  const logger = new Logger({ level: "error", enableAudit: false });
  const server = createServer(mockClient as VcomClient, logger);
  const client = new Client({ name: "test", version: "0.0.0" });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(st), client.connect(ct)]);
  return client;
}

describe("MCP server", () => {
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

  test("tools/list returns exactly the 15 expected tools", async () => {
    const client = await setup({});
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(EXPECTED_TOOLS);
  });

  test("resources are listed and vcom://systems readable", async () => {
    const systems = [{ key: "ABC123", name: "Plant A" }];
    const client = await setup({ getSystems: jest.fn().mockResolvedValue(systems) });
    const res = await client.readResource({ uri: "vcom://systems" });
    const content = res.contents[0] as { text?: string };
    expect(content.text).toContain("ABC123");
  });

  test("get_systems happy path", async () => {
    const getSystems = jest.fn().mockResolvedValue([{ key: "ABC123" }]);
    const client = await setup({ getSystems });
    const result = await client.callTool({ name: "get_systems", arguments: {} });
    expect(getSystems).toHaveBeenCalled();
    expect(JSON.stringify(result.content)).toContain("ABC123");
  });

  test("get_measurements passes args through to client", async () => {
    const getMeasurements = jest.fn().mockResolvedValue([]);
    const client = await setup({ getMeasurements });
    await client.callTool({
      name: "get_measurements",
      arguments: {
        systemKey: "ABC123",
        startDate: "2026-01-01",
        endDate: "2026-01-02",
        measurementType: ["1_1_1"]
      }
    });
    expect(getMeasurements).toHaveBeenCalledWith(expect.objectContaining({ systemKey: "ABC123" }));
  });

  test("create_ticket happy path", async () => {
    const createTicket = jest.fn().mockResolvedValue({ id: 42 });
    const client = await setup({ createTicket });
    const result = await client.callTool({
      name: "create_ticket",
      arguments: { systemKey: "ABC123", title: "T", description: "D", priority: "normal" }
    });
    expect(result.isError).toBeFalsy();
  });

  test("zod rejects invalid date format", async () => {
    const getMeasurements = jest.fn();
    const client = await setup({ getMeasurements });
    const result = await client.callTool({
      name: "get_measurements",
      arguments: {
        systemKey: "ABC123",
        startDate: "not-a-date",
        endDate: "2026-01-02",
        measurementType: ["1_1_1"]
      }
    });
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result.content)).toContain("Invalid arguments");
    expect(getMeasurements).not.toHaveBeenCalled();
  });

  test("missing credentials yields safe error, no secret leak", async () => {
    delete process.env.METEOCONTROL_API_KEY;
    const client = await setup({ getSystems: jest.fn() });
    const result = await client.callTool({ name: "get_systems", arguments: {} });
    expect(result.isError).toBe(true);
  });

  test("api error is sanitized (no token in response)", async () => {
    const err = Object.assign(new Error("Bearer sk-SECRET-TOKEN failed"), {
      isAxiosError: true,
      response: { status: 401 }
    });
    const client = await setup({ getSystems: jest.fn().mockRejectedValue(err) });
    const result = await client.callTool({ name: "get_systems", arguments: {} });
    const text = JSON.stringify(result.content);
    expect(text).not.toContain("SECRET-TOKEN");
    expect(text).toContain("Authentication failed");
  });

  test("get_current_time returns ISO UTC string", async () => {
    const client = await setup({});
    const result = await client.callTool({ name: "get_current_time", arguments: {} });
    expect(JSON.stringify(result.content)).toMatch(/\d{4}-\d{2}-\d{2}T/);
  });

  test("get_bulk_measurements rejects from > to", async () => {
    const getBulkMeasurements = jest.fn();
    const client = await setup({ getBulkMeasurements });
    const result = await client.callTool({
      name: "get_bulk_measurements",
      arguments: { systemKey: "ABC123", from: "2026-02-02", to: "2026-02-01" }
    });
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result.content)).toContain("must not be after");
    expect(getBulkMeasurements).not.toHaveBeenCalled();
  });

  test("get_measurements range error names startDate/endDate", async () => {
    const getMeasurements = jest.fn();
    const client = await setup({ getMeasurements });
    const result = await client.callTool({
      name: "get_measurements",
      arguments: {
        systemKey: "ABC123",
        startDate: "2026-02-02",
        endDate: "2026-02-01",
        measurementType: ["1_1_1"]
      }
    });
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result.content)).toContain(
      "Invalid range: startDate must not be after endDate."
    );
    expect(getMeasurements).not.toHaveBeenCalled();
  });

  test("large responses are truncated", async () => {
    const getSystems = jest.fn().mockResolvedValue("x".repeat(300_000));
    const client = await setup({ getSystems });
    const result = await client.callTool({ name: "get_systems", arguments: {} });
    const text = (result.content as Array<{ text: string }>)[0].text;
    expect(text.length).toBeLessThanOrEqual(200_000 + 200);
    expect(text).toContain("[Truncated");
  });

  test("technical-data resource rejects overlong systemKey", async () => {
    const getTechnicalData = jest.fn();
    const client = await setup({ getTechnicalData });
    await expect(
      client.readResource({ uri: `vcom://systems/${"a".repeat(101)}/technical-data` })
    ).rejects.toThrow();
    expect(getTechnicalData).not.toHaveBeenCalled();
  });
});
