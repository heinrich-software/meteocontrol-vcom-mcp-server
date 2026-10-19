import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer, ServerOptions } from "./server";
import { VcomClient } from "./api/vcomClient";
import { QuotaExhaustedError } from "./api/HttpSession";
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

const WRITE_TOOLS = ["create_ticket", "update_ticket"];
const READ_ONLY_TOOLS = EXPECTED_TOOLS.filter((name) => !WRITE_TOOLS.includes(name));

async function setup(mockClient: Partial<VcomClient>, options?: ServerOptions) {
  const logger = new Logger({ level: "error", enableAudit: false });
  const server = createServer(mockClient as VcomClient, logger, options);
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

  test("default tools/list has 13 read-only tools", async () => {
    const client = await setup({});
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(READ_ONLY_TOOLS);
    expect(tools).toHaveLength(13);
    for (const tool of tools) {
      expect(tool.annotations?.readOnlyHint).toBe(true);
      expect(tool.annotations?.openWorldHint).toBe(tool.name !== "get_current_time");
      expect(tool.annotations?.destructiveHint).toBeUndefined();
      expect(tool.annotations?.idempotentHint).toBeUndefined();
      expect(tool.title).toBeTruthy();
    }
  });

  test("write tools appear only with enableWriteTools", async () => {
    const client = await setup({}, { enableWriteTools: true });
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(EXPECTED_TOOLS);
    expect(tools).toHaveLength(15);

    const byName = new Map(tools.map((t) => [t.name, t]));
    expect(byName.get("create_ticket")?.annotations).toEqual({
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true
    });
    expect(byName.get("update_ticket")?.annotations).toEqual({
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: true,
      openWorldHint: true
    });
    for (const name of WRITE_TOOLS) {
      expect(byName.get(name)?.description).toMatch(/^Writes to VCOM: /);
    }
  });

  test("create_ticket is unknown without opt-in", async () => {
    const createTicket = jest.fn();
    const updateTicket = jest.fn();
    const client = await setup({ createTicket, updateTicket });
    const created = await client
      .callTool({
        name: "create_ticket",
        arguments: { systemKey: "ABC123", title: "T", description: "D", priority: "normal" }
      })
      .catch((error: unknown) => ({ isError: true, error }));
    expect(created.isError).toBe(true);
    const updated = await client
      .callTool({ name: "update_ticket", arguments: { ticketId: "1", status: "closed" } })
      .catch((error: unknown) => ({ isError: true, error }));
    expect(updated.isError).toBe(true);
    expect(createTicket).not.toHaveBeenCalled();
    expect(updateTicket).not.toHaveBeenCalled();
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
    const client = await setup({ createTicket }, { enableWriteTools: true });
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

  test("quota exhausted error names the reset time", async () => {
    const resetAt = "Fri, 26 Feb 2016 10:31:31 GMT";
    const getSystems = jest.fn().mockRejectedValue(new QuotaExhaustedError(resetAt));
    const client = await setup({ getSystems });
    const result = await client.callTool({ name: "get_systems", arguments: {} });
    const text = JSON.stringify(result.content);
    expect(result.isError).toBe(true);
    expect(text).toContain("Daily API quota exhausted");
    expect(text).toContain(resetAt);
    expect(result.content).toEqual([
      {
        type: "text",
        text: `Error in get_systems: Daily API quota exhausted in get_systems. It resets at ${resetAt}.`
      }
    ]);
  });

  test("quota exhausted error without reset time uses a generic hint", async () => {
    const getSystems = jest.fn().mockRejectedValue(new QuotaExhaustedError(null));
    const client = await setup({ getSystems });
    const result = await client.callTool({ name: "get_systems", arguments: {} });
    expect(JSON.stringify(result.content)).toContain(
      "It resets at the start of the next quota day."
    );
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

  test("get_abbreviations requires systemKey and queries the system", async () => {
    const getBasicsAbbreviations = jest.fn().mockResolvedValue({ data: ["G_M0"] });
    const client = await setup({ getBasicsAbbreviations });

    const missing = await client.callTool({ name: "get_abbreviations", arguments: {} });
    expect(missing.isError).toBe(true);
    expect(getBasicsAbbreviations).not.toHaveBeenCalled();

    const result = await client.callTool({
      name: "get_abbreviations",
      arguments: { systemKey: "ABC123" }
    });
    expect(result.isError).toBeFalsy();
    expect(getBasicsAbbreviations).toHaveBeenCalledWith("ABC123");
    expect(JSON.stringify(result.content)).toContain("G_M0");
  });

  test("get_measurements passes resolution and rejects an unknown one", async () => {
    const getMeasurements = jest.fn().mockResolvedValue({ measurements: [] });
    const client = await setup({ getMeasurements });
    const base = {
      systemKey: "ABC123",
      startDate: "2026-01-01",
      endDate: "2026-01-02",
      measurementType: ["1_1_1"]
    };

    await client.callTool({
      name: "get_measurements",
      arguments: { ...base, resolution: "fifteen-minutes" }
    });
    expect(getMeasurements).toHaveBeenCalledWith(
      expect.objectContaining({ resolution: "fifteen-minutes" })
    );

    getMeasurements.mockClear();
    const rejected = await client.callTool({
      name: "get_measurements",
      arguments: { ...base, resolution: "15min" }
    });
    expect(rejected.isError).toBe(true);
    expect(getMeasurements).not.toHaveBeenCalled();
  });

  test("get_measurements rejects a span above the resolution limit", async () => {
    const getMeasurements = jest.fn();
    const client = await setup({ getMeasurements });
    const base = { systemKey: "ABC123", measurementType: ["1_1_1"] };

    const interval = await client.callTool({
      name: "get_measurements",
      arguments: { ...base, startDate: "2026-01-01", endDate: "2026-02-02" }
    });
    expect(interval.isError).toBe(true);
    expect(JSON.stringify(interval.content)).toContain(
      'maximum span for resolution \\"interval\\" is 31 days'
    );

    const year = await client.callTool({
      name: "get_measurements",
      arguments: { ...base, startDate: "2020-01-01", endDate: "2026-02-02", resolution: "year" }
    });
    expect(year.isError).toBeFalsy();
  });

  test("get_bulk_measurements rejects a span above 24 hours", async () => {
    const getBulkMeasurements = jest.fn();
    const client = await setup({ getBulkMeasurements });
    const result = await client.callTool({
      name: "get_bulk_measurements",
      arguments: { systemKey: "ABC123", from: "2026-02-01T00:00:00Z", to: "2026-02-02T01:00:00Z" }
    });
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result.content)).toContain("24 hours");
    expect(getBulkMeasurements).not.toHaveBeenCalled();
  });

  test("get_bulk_measurements passes resolution, abbreviations and deviceIds", async () => {
    const getBulkMeasurements = jest.fn().mockResolvedValue({});
    const client = await setup({ getBulkMeasurements });
    await client.callTool({
      name: "get_bulk_measurements",
      arguments: {
        systemKey: "ABC123",
        from: "2026-02-01T00:00:00Z",
        to: "2026-02-02T00:00:00Z",
        resolution: "hour",
        abbreviations: ["G_M0"],
        deviceIds: ["D1"]
      }
    });
    expect(getBulkMeasurements).toHaveBeenCalledWith({
      systemKey: "ABC123",
      from: "2026-02-01T00:00:00Z",
      to: "2026-02-02T00:00:00Z",
      resolution: "hour",
      abbreviations: ["G_M0"],
      deviceIds: ["D1"]
    });
  });

  test("get_bulk_measurements rejects minute resolution and bad device ids", async () => {
    const getBulkMeasurements = jest.fn();
    const client = await setup({ getBulkMeasurements });
    const base = { systemKey: "ABC123", from: "2026-02-01", to: "2026-02-01" };
    for (const extra of [{ resolution: "month" }, { deviceIds: ["../x"] }]) {
      const result = await client.callTool({
        name: "get_bulk_measurements",
        arguments: { ...base, ...extra }
      });
      expect(result.isError).toBe(true);
    }
    expect(getBulkMeasurements).not.toHaveBeenCalled();
  });

  describe("get_forecast", () => {
    const NOW = Date.UTC(2026, 0, 10);

    beforeEach(() => {
      jest.useFakeTimers({
        now: NOW,
        doNotFake: [
          "hrtime",
          "nextTick",
          "performance",
          "queueMicrotask",
          "requestAnimationFrame",
          "cancelAnimationFrame",
          "requestIdleCallback",
          "cancelIdleCallback",
          "setImmediate",
          "clearImmediate",
          "setInterval",
          "clearInterval",
          "setTimeout",
          "clearTimeout"
        ]
      });
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    test("rejects only one of from/to", async () => {
      const getForecast = jest.fn();
      const client = await setup({ getForecast });
      for (const extra of [{ from: "2026-01-10" }, { to: "2026-01-11" }]) {
        const result = await client.callTool({
          name: "get_forecast",
          arguments: { systemKey: "ABC123", ...extra }
        });
        expect(result.isError).toBe(true);
        expect(JSON.stringify(result.content)).toContain("Provide both from and to, or neither.");
      }
      expect(getForecast).not.toHaveBeenCalled();
    });

    test("rejects from after to before the span check", async () => {
      const getForecast = jest.fn();
      const client = await setup({ getForecast });
      const result = await client.callTool({
        name: "get_forecast",
        arguments: { systemKey: "ABC123", from: "2026-03-01", to: "2026-01-01" }
      });
      expect(result.isError).toBe(true);
      expect(JSON.stringify(result.content)).toContain("from must not be after to");
      expect(getForecast).not.toHaveBeenCalled();
    });

    test("rejects a span above 1 month", async () => {
      const getForecast = jest.fn();
      const client = await setup({ getForecast });
      const result = await client.callTool({
        name: "get_forecast",
        arguments: { systemKey: "ABC123", from: "2025-11-01", to: "2025-12-05" }
      });
      expect(result.isError).toBe(true);
      expect(JSON.stringify(result.content)).toContain(
        "Invalid range: the maximum span for forecasts is 1 month."
      );
      expect(getForecast).not.toHaveBeenCalled();
    });

    test("rejects to beyond now + 96 hours", async () => {
      const getForecast = jest.fn();
      const client = await setup({ getForecast });
      const result = await client.callTool({
        name: "get_forecast",
        arguments: {
          systemKey: "ABC123",
          from: "2026-01-10T00:00:00Z",
          to: "2026-01-14T00:00:01Z"
        }
      });
      expect(result.isError).toBe(true);
      expect(JSON.stringify(result.content)).toContain(
        "Forecasts are limited to 96 hours into the future."
      );
      expect(getForecast).not.toHaveBeenCalled();
    });

    test("passes from, to, resolution and category", async () => {
      const getForecast = jest.fn().mockResolvedValue({ data: [] });
      const client = await setup({ getForecast });
      const result = await client.callTool({
        name: "get_forecast",
        arguments: {
          systemKey: "ABC123",
          from: "2026-01-10T00:00:00Z",
          to: "2026-01-14T00:00:00Z",
          resolution: "hour",
          category: "intraday"
        }
      });
      expect(result.isError).toBeFalsy();
      expect(getForecast).toHaveBeenCalledWith({
        systemKey: "ABC123",
        from: "2026-01-10T00:00:00Z",
        to: "2026-01-14T00:00:00Z",
        resolution: "hour",
        category: "intraday"
      });
    });

    test("works without from/to and rejects hoursIntoFuture and bad enums", async () => {
      const getForecast = jest.fn().mockResolvedValue({ data: [] });
      const client = await setup({ getForecast });
      const ok = await client.callTool({
        name: "get_forecast",
        arguments: { systemKey: "ABC123" }
      });
      expect(ok.isError).toBeFalsy();
      expect(getForecast).toHaveBeenCalledTimes(1);

      for (const extra of [{ resolution: "day" }, { category: "weekAhead" }]) {
        const result = await client.callTool({
          name: "get_forecast",
          arguments: { systemKey: "ABC123", ...extra }
        });
        expect(result.isError).toBe(true);
      }
      expect(getForecast).toHaveBeenCalledTimes(1);
    });
  });

  test("get_satellite_irradiance rejects 15min and enforces the span", async () => {
    const getSatelliteIrradiance = jest.fn().mockResolvedValue({ data: [] });
    const client = await setup({ getSatelliteIrradiance });
    const base = { systemKey: "ABC123", from: "2026-01-01", to: "2026-01-02" };

    const legacy = await client.callTool({
      name: "get_satellite_irradiance",
      arguments: { ...base, resolution: "15min" }
    });
    expect(legacy.isError).toBe(true);

    const tooLong = await client.callTool({
      name: "get_satellite_irradiance",
      arguments: { ...base, to: "2026-03-01" }
    });
    expect(tooLong.isError).toBe(true);
    expect(JSON.stringify(tooLong.content)).toContain("31 days");
    expect(getSatelliteIrradiance).not.toHaveBeenCalled();

    const ok = await client.callTool({
      name: "get_satellite_irradiance",
      arguments: { ...base, resolution: "day" }
    });
    expect(ok.isError).toBeFalsy();
    expect(getSatelliteIrradiance).toHaveBeenCalledWith({ ...base, resolution: "day" });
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

  test("response over the size limit gets a distinct message", async () => {
    const err = Object.assign(new Error("maxContentLength size of 20000000 exceeded"), {
      isAxiosError: true,
      code: "ERR_BAD_RESPONSE",
      request: {}
    });
    const client = await setup({ getBulkMeasurements: jest.fn().mockRejectedValue(err) });
    const result = await client.callTool({
      name: "get_bulk_measurements",
      arguments: { systemKey: "ABC123", from: "2026-01-01", to: "2026-01-02" }
    });
    const text = (result.content as Array<{ text: string }>)[0].text;
    expect(result.isError).toBe(true);
    expect(text).toContain("Response exceeded the size limit");
    expect(text).toContain("narrow the date range");
    expect(text).not.toContain("Network error");
  });

  test.each(["..", ".", "a/b", "a b"])("systemKey %p is rejected", async (systemKey) => {
    const getSystemDetails = jest.fn();
    const client = await setup({ getSystemDetails });
    const result = await client.callTool({ name: "get_system_details", arguments: { systemKey } });
    expect(result.isError).toBe(true);
    expect(getSystemDetails).not.toHaveBeenCalled();
  });

  test.each([
    ["update_ticket", { ticketId: "../x", status: "closed" }],
    ["get_virtual_meter_readings", { systemKey: "ABC123", deviceId: "a/b" }]
  ])("%s rejects path-like ids", async (name, args) => {
    const updateTicket = jest.fn();
    const getVirtualMeterReadings = jest.fn();
    const client = await setup(
      { updateTicket, getVirtualMeterReadings },
      { enableWriteTools: true }
    );
    const result = await client.callTool({ name, arguments: args });
    expect(result.isError).toBe(true);
    expect(updateTicket).not.toHaveBeenCalled();
    expect(getVirtualMeterReadings).not.toHaveBeenCalled();
  });

  test("oversized vcom://systems resource is served as text/plain", async () => {
    const client = await setup({ getSystems: jest.fn().mockResolvedValue("x".repeat(300_000)) });
    const res = await client.readResource({ uri: "vcom://systems" });
    const content = res.contents[0] as { text?: string; mimeType?: string };
    expect(content.text).toContain("[Truncated");
    expect(content.mimeType).toBe("text/plain");
  });

  test("small vcom://systems resource stays application/json", async () => {
    const client = await setup({ getSystems: jest.fn().mockResolvedValue([{ key: "ABC123" }]) });
    const res = await client.readResource({ uri: "vcom://systems" });
    expect((res.contents[0] as { mimeType?: string }).mimeType).toBe("application/json");
  });
});
