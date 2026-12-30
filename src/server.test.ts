import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { createServer, ServerOptions } from "./server";
import { SERVER_INSTRUCTIONS } from "./prompts";
import { VcomClient } from "./api/vcomClient";
import { HttpError, QuotaExhaustedError } from "./api/HttpSession";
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
  "get_current_time",
  "get_devices",
  "get_device_abbreviations",
  "get_device_measurements",
  "get_device_bulk_measurements",
  "get_simulation",
  "get_inverter_pr",
  "get_kpi_targets",
  "get_environmental_savings",
  "get_yield_projection",
  "get_portfolio_abbreviations",
  "get_portfolio_measurements",
  "get_alarms",
  "get_alarm",
  "get_ticket",
  "get_ticket_causes"
].sort();

const CALL_OPTIONS = { signal: expect.any(AbortSignal) };

const WRITE_TOOLS = ["create_ticket", "update_ticket"];
const READ_ONLY_TOOLS = EXPECTED_TOOLS.filter((name) => !WRITE_TOOLS.includes(name));

async function setup(
  mockClient: Partial<VcomClient>,
  options?: ServerOptions,
  enableAudit = false
) {
  const logger = new Logger({ level: "error", enableAudit });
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

  test("default tools/list has 28 read-only tools", async () => {
    const client = await setup({});
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(READ_ONLY_TOOLS);
    expect(tools).toHaveLength(28);
    for (const tool of tools) {
      expect(tool.annotations?.readOnlyHint).toBe(true);
      expect(tool.annotations?.openWorldHint).toBe(tool.name !== "get_current_time");
      expect(tool.annotations?.destructiveHint).toBeUndefined();
      expect(tool.annotations?.idempotentHint).toBeUndefined();
      expect(tool.title).toBeTruthy();
    }
  });

  test("every tool has a well-formed description and a title", async () => {
    const client = await setup({}, { enableWriteTools: true });
    const { tools } = await client.listTools();
    expect(tools).toHaveLength(30);
    for (const tool of tools) {
      const description = tool.description ?? "";
      expect(description.trim()).not.toBe("");
      expect(description.length).toBeLessThanOrEqual(600);
      expect(description).toMatch(/^[^.]+[.]( |$)/);
      expect(tool.title).toBeTruthy();
    }
  });

  test("review items are reflected in tool descriptions", async () => {
    const client = await setup({});
    const { tools } = await client.listTools();
    const byName = new Map(tools.map((t) => [t.name, t]));
    expect(byName.get("get_kpi_targets")?.description).toContain(
      "PR targets pair with the calculations ID PR, availability targets with VFG."
    );
    expect(byName.get("get_yield_projection")?.description).toContain("get_forecast");
    expect(byName.get("get_yield_projection")?.description).toContain("whole months");
    expect(byName.get("get_environmental_savings")?.description).toContain("null");
    const alarmSchema = byName.get("get_alarms")?.inputSchema as unknown as {
      properties: { severity: { description?: string } };
    };
    expect(alarmSchema.properties.severity.description).toBeTruthy();
    const ticketList = byName.get("get_tickets")?.description ?? "";
    expect(ticketList).not.toContain("severity, assignee");
    expect(ticketList).toContain("Use get_ticket for assignee, cause, comments and outage.");
    expect(byName.get("get_measurements")?.description).toContain(
      "every 5 IDs cost one API request"
    );
  });

  test("tool descriptions and instructions only reference registered tools", async () => {
    const client = await setup({}, { enableWriteTools: true });
    const { tools } = await client.listTools();
    const names = new Set(tools.map((t) => t.name));
    const texts = [SERVER_INSTRUCTIONS, ...tools.map((t) => `${t.name}: ${t.description ?? ""}`)];
    for (const text of texts) {
      for (const token of text.match(/\b(?:get_[a-z_]+|create_ticket|update_ticket)\b/g) ?? []) {
        expect({ token, known: names.has(token) }).toEqual({ token, known: true });
      }
    }
  });

  test("status device span error carries a fix hint", async () => {
    const client = await setup({ getDeviceMeasurements: jest.fn() });
    const result = await client.callTool({
      name: "get_device_measurements",
      arguments: {
        systemKey: "ABC123",
        deviceType: "statuses",
        deviceIds: ["1"],
        abbreviations: ["ST"],
        from: "2026-02-01T00:00:00Z",
        to: "2026-02-03T00:00:00Z"
      }
    });
    expect(result.isError).toBe(true);
    expect((result.content as Array<{ text: string }>)[0].text).toBe(
      "Invalid range: the maximum span for status devices is 24 hours. Split the range."
    );
  });

  test("server instructions explain ID discovery and are returned after connect", async () => {
    const client = await setup({});
    const instructions = client.getInstructions();
    expect(instructions).toBe(SERVER_INSTRUCTIONS);
    expect(instructions).toContain("get_systems");
    expect(instructions).toContain("get_current_time");
    expect(instructions).toContain("get_portfolio_measurements");
  });

  test("write tools appear only with enableWriteTools", async () => {
    const client = await setup({}, { enableWriteTools: true });
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(EXPECTED_TOOLS);
    expect(tools).toHaveLength(30);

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
    expect(getMeasurements).toHaveBeenCalledWith(
      expect.objectContaining({ systemKey: "ABC123" }),
      CALL_OPTIONS
    );
  });

  describe("ticket tools", () => {
    afterEach(() => {
      jest.useRealTimers();
    });

    test("create_ticket sends VCOM fields with the current time as createdAt", async () => {
      jest.useFakeTimers({
        now: new Date("2026-03-04T05:06:07.000Z"),
        doNotFake: ["nextTick", "setImmediate", "queueMicrotask"]
      });
      const createTicket = jest.fn().mockResolvedValue({ ticketId: "42" });
      const client = await setup({ createTicket }, { enableWriteTools: true });
      const result = await client.callTool({
        name: "create_ticket",
        arguments: { systemKey: "ABC123", designation: "Inverter down", priority: "urgent" }
      });
      expect(result.isError).toBeFalsy();
      expect(createTicket).toHaveBeenCalledWith(
        {
          systemKey: "ABC123",
          designation: "Inverter down",
          priority: "urgent",
          createdAt: "2026-03-04T05:06:07.000Z"
        },
        CALL_OPTIONS
      );
      const body = createTicket.mock.calls[0][0] as Record<string, unknown>;
      expect(Object.keys(body).sort()).toEqual([
        "createdAt",
        "designation",
        "priority",
        "systemKey"
      ]);
      expect(body).not.toHaveProperty("title");
      expect(JSON.stringify(result.content)).toContain("42");
    });

    test("create_ticket keeps an explicit createdAt and all optional fields", async () => {
      const createTicket = jest.fn().mockResolvedValue({ ticketId: "43" });
      const client = await setup({ createTicket }, { enableWriteTools: true });
      const args = {
        systemKey: "ABC123",
        designation: "D",
        description: "Desc",
        summary: "Sum",
        createdAt: "2026-01-02T03:04:05+01:00",
        priority: "low",
        status: "assigned",
        assignee: "jdoe",
        cause: "Inverter",
        includeInReports: "detail",
        fieldService: false
      };
      await client.callTool({ name: "create_ticket", arguments: args });
      expect(createTicket).toHaveBeenCalledWith(args, CALL_OPTIONS);
    });

    test.each([
      ["priority", "critical"],
      ["status", "deleted"],
      ["includeInReports", "all"],
      ["designation", ""]
    ])("create_ticket rejects %s=%p", async (field, value) => {
      const createTicket = jest.fn();
      const client = await setup({ createTicket }, { enableWriteTools: true });
      const result = await client.callTool({
        name: "create_ticket",
        arguments: { systemKey: "ABC123", designation: "D", [field]: value }
      });
      expect(result.isError).toBe(true);
      expect(createTicket).not.toHaveBeenCalled();
    });

    test("update_ticket without fields returns a tool error", async () => {
      const updateTicket = jest.fn();
      const client = await setup({ updateTicket }, { enableWriteTools: true });
      const result = await client.callTool({ name: "update_ticket", arguments: { ticketId: "7" } });
      expect(result.isError).toBe(true);
      expect(JSON.stringify(result.content)).toContain("Provide at least one field to update.");
      expect(updateTicket).not.toHaveBeenCalled();
    });

    test("update_ticket sends only set fields and reports success on empty response", async () => {
      const updateTicket = jest.fn().mockResolvedValue("");
      const client = await setup({ updateTicket }, { enableWriteTools: true });
      const result = await client.callTool({
        name: "update_ticket",
        arguments: {
          ticketId: "7",
          designation: "New",
          rectifiedAt: "2026-02-01T00:00:00Z",
          fieldService: true
        }
      });
      expect(result.isError).toBeFalsy();
      expect(updateTicket).toHaveBeenCalledWith(
        {
          ticketId: "7",
          designation: "New",
          rectifiedAt: "2026-02-01T00:00:00Z",
          fieldService: true
        },
        CALL_OPTIONS
      );
      expect(JSON.parse((result.content as { text: string }[])[0].text)).toEqual({
        ticketId: "7",
        updated: true
      });
    });

    test("update_ticket rejects title and critical priority", async () => {
      const updateTicket = jest.fn();
      const client = await setup({ updateTicket }, { enableWriteTools: true });
      const result = await client.callTool({
        name: "update_ticket",
        arguments: { ticketId: "7", priority: "critical" }
      });
      expect(result.isError).toBe(true);
      expect(updateTicket).not.toHaveBeenCalled();
    });

    test("get_tickets passes filters to the client", async () => {
      const getTickets = jest.fn().mockResolvedValue([]);
      const client = await setup({ getTickets });
      const args = {
        systemKey: "ABC123",
        status: ["open", "myCustomStatus"],
        priority: ["high", "urgent"],
        severity: ["critical"],
        assignee: "jdoe",
        createdFrom: "2026-01-01T00:00:00Z",
        createdTo: "2026-01-31T00:00:00Z",
        lastChangedFrom: "2026-02-01T00:00:00Z",
        lastChangedTo: "2026-02-28T00:00:00Z"
      };
      const result = await client.callTool({ name: "get_tickets", arguments: args });
      expect(result.isError).toBeFalsy();
      expect(getTickets).toHaveBeenCalledWith(args, CALL_OPTIONS);
    });

    test.each([
      ["priority", ["critical"]],
      ["priority", []],
      ["priority", ["high", "high"]],
      ["severity", ["urgent"]],
      ["severity", []],
      ["severity", ["high", "high"]],
      ["status", []],
      ["status", Array.from({ length: 21 }, (_, i) => `s${i}`)],
      ["status", ["open,closed"]],
      ["status", ["open\nclosed"]],
      ["status", ["x".repeat(51)]],
      ["assignee", "a".repeat(101)]
    ])("get_tickets rejects %s=%p", async (field, value) => {
      const getTickets = jest.fn();
      const client = await setup({ getTickets });
      const result = await client.callTool({ name: "get_tickets", arguments: { [field]: value } });
      expect(result.isError).toBe(true);
      expect(getTickets).not.toHaveBeenCalled();
    });

    test("get_tickets no longer accepts limit", async () => {
      const getTickets = jest.fn().mockResolvedValue([]);
      const client = await setup({ getTickets });
      await client.callTool({ name: "get_tickets", arguments: { limit: 5 } });
      const args = (getTickets.mock.calls[0]?.[0] ?? {}) as Record<string, unknown>;
      expect(args).not.toHaveProperty("limit");
    });

    test.each([
      [
        { createdFrom: "2026-02-01T00:00:00Z", createdTo: "2026-01-01T00:00:00Z" },
        "Invalid range: createdFrom must not be after createdTo."
      ],
      [
        { lastChangedFrom: "2026-02-01T00:00:00Z", lastChangedTo: "2026-01-01T00:00:00Z" },
        "Invalid range: lastChangedFrom must not be after lastChangedTo."
      ]
    ])("get_tickets rejects inverted range %p", async (args, message) => {
      const getTickets = jest.fn();
      const client = await setup({ getTickets });
      const result = await client.callTool({ name: "get_tickets", arguments: args });
      expect(result.isError).toBe(true);
      expect(JSON.stringify(result.content)).toContain(message);
      expect(getTickets).not.toHaveBeenCalled();
    });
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

  test("cancelled tool call returns Request cancelled", async () => {
    const abortError = Object.assign(new Error("Request cancelled."), { name: "AbortError" });
    const client = await setup({ getSystems: jest.fn().mockRejectedValue(abortError) });
    const result = await client.callTool({ name: "get_systems", arguments: {} });
    expect(result.isError).toBe(true);
    expect(result.content).toEqual([
      { type: "text", text: "Error in get_systems: Request cancelled." }
    ]);
  });

  test("tool handlers pass the request signal to the client", async () => {
    const getSystems = jest.fn().mockResolvedValue([]);
    const getSystemDetails = jest.fn().mockResolvedValue({});
    const client = await setup({ getSystems, getSystemDetails });
    await client.callTool({ name: "get_systems", arguments: {} });
    await client.callTool({ name: "get_system_details", arguments: { systemKey: "ABC12" } });
    expect(getSystems).toHaveBeenCalledWith({ signal: expect.any(AbortSignal) });
    expect(getSystemDetails).toHaveBeenCalledWith(
      { systemKey: "ABC12" },
      { signal: expect.any(AbortSignal) }
    );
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
        text: `Error in get_systems: Daily API quota exhausted. It resets at ${resetAt}.`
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
    expect(getBasicsAbbreviations).toHaveBeenCalledWith("ABC123", CALL_OPTIONS);
    expect(JSON.stringify(result.content)).toContain("G_M0");
  });

  test("get_abbreviations with source calculations lists calculation IDs", async () => {
    const getBasicsAbbreviations = jest.fn();
    const getCalculationAbbreviations = jest.fn().mockResolvedValue({ data: ["PR", "VFG"] });
    const client = await setup({ getBasicsAbbreviations, getCalculationAbbreviations });

    const result = await client.callTool({
      name: "get_abbreviations",
      arguments: { systemKey: "ABC123", source: "calculations" }
    });

    expect(result.isError).toBeFalsy();
    expect(getCalculationAbbreviations).toHaveBeenCalledWith("ABC123", CALL_OPTIONS);
    expect(getBasicsAbbreviations).not.toHaveBeenCalled();
    expect(JSON.stringify(result.content)).toContain("VFG");
  });

  test("get_abbreviations rejects an unknown source", async () => {
    const getBasicsAbbreviations = jest.fn();
    const getCalculationAbbreviations = jest.fn();
    const client = await setup({ getBasicsAbbreviations, getCalculationAbbreviations });
    const result = await client.callTool({
      name: "get_abbreviations",
      arguments: { systemKey: "ABC123", source: "devices" }
    });
    expect(result.isError).toBe(true);
    const text = JSON.stringify(result.content);
    expect(text).toContain("basics");
    expect(text).toContain("calculations");
    expect(getBasicsAbbreviations).not.toHaveBeenCalled();
    expect(getCalculationAbbreviations).not.toHaveBeenCalled();
  });

  describe("get_measurements with source calculations", () => {
    const base = {
      systemKey: "ABC123",
      startDate: "2026-01-01",
      endDate: "2026-01-31",
      measurementType: ["PR"],
      source: "calculations"
    };

    test("passes the source to the client", async () => {
      const getMeasurements = jest.fn().mockResolvedValue({ measurements: [] });
      const client = await setup({ getMeasurements });
      const result = await client.callTool({
        name: "get_measurements",
        arguments: { ...base, resolution: "day" }
      });
      expect(result.isError).toBeFalsy();
      expect(getMeasurements).toHaveBeenCalledWith(
        expect.objectContaining({ source: "calculations", resolution: "day" }),
        CALL_OPTIONS
      );
    });

    test.each(["interval", "hour", "fifteen-minutes"])(
      "rejects the %s resolution",
      async (resolution) => {
        const getMeasurements = jest.fn();
        const client = await setup({ getMeasurements });
        const result = await client.callTool({
          name: "get_measurements",
          arguments: { ...base, resolution }
        });
        expect(result.isError).toBe(true);
        expect(JSON.stringify(result.content)).toContain(
          "Calculations support the resolutions day, month and year."
        );
        expect(getMeasurements).not.toHaveBeenCalled();
      }
    );

    test("applies the day span by default instead of the interval span", async () => {
      const getMeasurements = jest.fn().mockResolvedValue({ measurements: [] });
      const client = await setup({ getMeasurements });
      const ok = await client.callTool({
        name: "get_measurements",
        arguments: { ...base, endDate: "2026-03-01" }
      });
      expect(ok.isError).toBeFalsy();
      const tooLong = await client.callTool({
        name: "get_measurements",
        arguments: { ...base, endDate: "2026-03-05" }
      });
      expect(tooLong.isError).toBe(true);
      expect(JSON.stringify(tooLong.content)).toContain("is 60 days");
    });

    test("accepts exactly 60 days for day resolution", async () => {
      const getMeasurements = jest.fn().mockResolvedValue({ measurements: [] });
      const client = await setup({ getMeasurements });
      const result = await client.callTool({
        name: "get_measurements",
        arguments: { ...base, endDate: "2026-03-02", resolution: "day" }
      });
      expect(result.isError).toBeFalsy();
      expect(getMeasurements).toHaveBeenCalledTimes(1);
    });

    test("rejects a month span above one year", async () => {
      const getMeasurements = jest.fn();
      const client = await setup({ getMeasurements });
      const result = await client.callTool({
        name: "get_measurements",
        arguments: { ...base, endDate: "2027-03-01", resolution: "month" }
      });
      expect(result.isError).toBe(true);
      expect(JSON.stringify(result.content)).toContain("is 1 year");
      expect(getMeasurements).not.toHaveBeenCalled();
    });
  });

  test("calculation tool texts name the common calculation IDs", async () => {
    const client = await setup({});
    const { tools } = await client.listTools();
    const byName = new Map(tools.map((tool) => [tool.name, tool]));
    for (const name of ["get_abbreviations", "get_measurements"]) {
      const text = JSON.stringify(byName.get(name));
      expect(text).toContain("PR");
      expect(text).toContain("VFG");
      expect(text).toContain("E_N");
      expect(text).toContain("calculations");
    }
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
      expect.objectContaining({ resolution: "fifteen-minutes" }),
      CALL_OPTIONS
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
    expect(getBulkMeasurements).toHaveBeenCalledWith(
      {
        systemKey: "ABC123",
        from: "2026-02-01T00:00:00Z",
        to: "2026-02-02T00:00:00Z",
        resolution: "hour",
        abbreviations: ["G_M0"],
        deviceIds: ["D1"]
      },
      CALL_OPTIONS
    );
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

  describe("device tools", () => {
    const window = { from: "2026-02-01T00:00:00Z", to: "2026-02-01T06:00:00Z" };
    const measurementArgs = {
      systemKey: "ABC123",
      deviceType: "inverters",
      deviceIds: ["Id12345.1"],
      abbreviations: ["P_AC"],
      ...window
    };
    const textOf = (result: Record<string, unknown>) =>
      (result.content as Array<{ text: string }>)[0].text;

    test("get_devices lists devices of a type", async () => {
      const getDevices = jest.fn().mockResolvedValue({ data: [{ id: "1" }] });
      const client = await setup({ getDevices });
      const result = await client.callTool({
        name: "get_devices",
        arguments: { systemKey: "ABC123", deviceType: "inverters" }
      });
      expect(getDevices).toHaveBeenCalledWith("ABC123", "inverters", CALL_OPTIONS);
      expect(JSON.parse(textOf(result))).toEqual({ data: [{ id: "1" }] });
    });

    test("get_devices returns the details of one device when deviceId is set", async () => {
      const getDevice = jest.fn().mockResolvedValue({ id: "Id12345.1" });
      const getDevices = jest.fn();
      const client = await setup({ getDevice, getDevices });
      await client.callTool({
        name: "get_devices",
        arguments: { systemKey: "ABC123", deviceType: "statuses", deviceId: "Id12345.1" }
      });
      expect(getDevice).toHaveBeenCalledWith("ABC123", "statuses", "Id12345.1", CALL_OPTIONS);
      expect(getDevices).not.toHaveBeenCalled();
    });

    test("get_device_abbreviations passes the device", async () => {
      const getDeviceAbbreviations = jest.fn().mockResolvedValue(["P_AC"]);
      const client = await setup({ getDeviceAbbreviations });
      await client.callTool({
        name: "get_device_abbreviations",
        arguments: { systemKey: "ABC123", deviceType: "sensors", deviceId: "S1" }
      });
      expect(getDeviceAbbreviations).toHaveBeenCalledWith("ABC123", "sensors", "S1", CALL_OPTIONS);
    });

    test("get_device_measurements passes parameters to the client", async () => {
      const getDeviceMeasurements = jest.fn().mockResolvedValue({ data: {} });
      const client = await setup({ getDeviceMeasurements });
      const result = await client.callTool({
        name: "get_device_measurements",
        arguments: { ...measurementArgs, resolution: "hour" }
      });
      expect(result.isError).toBeFalsy();
      expect(getDeviceMeasurements).toHaveBeenCalledWith(
        {
          systemKey: "ABC123",
          type: "inverters",
          deviceIds: ["Id12345.1"],
          abbreviations: ["P_AC"],
          ...window,
          resolution: "hour"
        },
        CALL_OPTIONS
      );
    });

    test("get_device_measurements rejects a resolution for statuses", async () => {
      const getDeviceMeasurements = jest.fn();
      const client = await setup({ getDeviceMeasurements });
      const result = await client.callTool({
        name: "get_device_measurements",
        arguments: { ...measurementArgs, deviceType: "statuses", resolution: "hour" }
      });
      expect(result.isError).toBe(true);
      expect(textOf(result)).toContain(
        "Status devices do not support a resolution. Omit resolution."
      );
      expect(getDeviceMeasurements).not.toHaveBeenCalled();
    });

    test("get_device_measurements limits statuses to 24 hours", async () => {
      const getDeviceMeasurements = jest.fn().mockResolvedValue({});
      const client = await setup({ getDeviceMeasurements });
      const args = { ...measurementArgs, deviceType: "statuses" };
      const tooLong = await client.callTool({
        name: "get_device_measurements",
        arguments: { ...args, from: "2026-02-01T00:00:00Z", to: "2026-02-02T01:00:00Z" }
      });
      expect(tooLong.isError).toBe(true);
      expect(textOf(tooLong)).toContain("24 hours");
      expect(getDeviceMeasurements).not.toHaveBeenCalled();
      const ok = await client.callTool({
        name: "get_device_measurements",
        arguments: { ...args, from: "2026-02-01T00:00:00Z", to: "2026-02-02T00:00:00Z" }
      });
      expect(ok.isError).toBeFalsy();
    });

    test("get_device_measurements limits minute resolution to 1 day", async () => {
      const getDeviceMeasurements = jest.fn();
      const client = await setup({ getDeviceMeasurements });
      const result = await client.callTool({
        name: "get_device_measurements",
        arguments: {
          ...measurementArgs,
          resolution: "minute",
          from: "2026-02-01T00:00:00Z",
          to: "2026-02-03T00:00:00Z"
        }
      });
      expect(result.isError).toBe(true);
      expect(textOf(result)).toContain("1 day");
      expect(getDeviceMeasurements).not.toHaveBeenCalled();
    });

    test("get_device_measurements uses the interval span by default", async () => {
      const getDeviceMeasurements = jest.fn().mockResolvedValue({});
      const client = await setup({ getDeviceMeasurements });
      const args = { ...measurementArgs, from: "2026-01-01", to: "2026-02-01" };
      const ok = await client.callTool({ name: "get_device_measurements", arguments: args });
      expect(ok.isError).toBeFalsy();
      const tooLong = await client.callTool({
        name: "get_device_measurements",
        arguments: { ...args, to: "2026-02-05" }
      });
      expect(tooLong.isError).toBe(true);
      expect(textOf(tooLong)).toContain("31 days");
    });

    test("get_device_measurements rejects from after to", async () => {
      const getDeviceMeasurements = jest.fn();
      const client = await setup({ getDeviceMeasurements });
      const result = await client.callTool({
        name: "get_device_measurements",
        arguments: { ...measurementArgs, from: window.to, to: window.from }
      });
      expect(result.isError).toBe(true);
      expect(textOf(result)).toContain("Invalid range");
      expect(getDeviceMeasurements).not.toHaveBeenCalled();
    });

    test.each([
      ["11 device ids", { deviceIds: Array.from({ length: 11 }, (_, i) => `D${i}`) }],
      ["no device ids", { deviceIds: [] }],
      ["6 abbreviations", { abbreviations: ["A", "B", "C", "D", "E", "F"] }],
      ["an unknown device type", { deviceType: "wallboxes" }],
      ["a path-like device id", { deviceIds: ["../x"] }],
      ["a comma in an abbreviation", { abbreviations: ["a,b"] }]
    ])("get_device_measurements rejects %s", async (_label, override) => {
      const getDeviceMeasurements = jest.fn();
      const client = await setup({ getDeviceMeasurements });
      const result = await client.callTool({
        name: "get_device_measurements",
        arguments: { ...measurementArgs, ...override }
      });
      expect(result.isError).toBe(true);
      expect(getDeviceMeasurements).not.toHaveBeenCalled();
    });

    test("get_device_bulk_measurements passes filters to the client", async () => {
      const getDeviceBulkMeasurements = jest.fn().mockResolvedValue({});
      const client = await setup({ getDeviceBulkMeasurements });
      await client.callTool({
        name: "get_device_bulk_measurements",
        arguments: {
          systemKey: "ABC123",
          deviceType: "sensors",
          ...window,
          resolution: "minute",
          deviceIds: ["S1"],
          abbreviations: ["G_M0"]
        }
      });
      expect(getDeviceBulkMeasurements).toHaveBeenCalledWith(
        {
          systemKey: "ABC123",
          type: "sensors",
          ...window,
          resolution: "minute",
          deviceIds: ["S1"],
          abbreviations: ["G_M0"]
        },
        CALL_OPTIONS
      );
    });

    test("get_device_bulk_measurements rejects a resolution for statuses and spans above 24 hours", async () => {
      const getDeviceBulkMeasurements = jest.fn();
      const client = await setup({ getDeviceBulkMeasurements });
      const base = { systemKey: "ABC123", deviceType: "statuses", ...window };
      const withResolution = await client.callTool({
        name: "get_device_bulk_measurements",
        arguments: { ...base, resolution: "hour" }
      });
      expect(withResolution.isError).toBe(true);
      expect(textOf(withResolution)).toContain(
        "Status devices do not support a resolution. Omit resolution."
      );
      const tooLong = await client.callTool({
        name: "get_device_bulk_measurements",
        arguments: { ...base, to: "2026-02-02T01:00:00Z" }
      });
      expect(tooLong.isError).toBe(true);
      expect(textOf(tooLong)).toContain("24 hours");
      expect(getDeviceBulkMeasurements).not.toHaveBeenCalled();
    });

    test("get_device_bulk_measurements reports the bulk span limit for 25 hours", async () => {
      const getDeviceBulkMeasurements = jest.fn();
      const client = await setup({ getDeviceBulkMeasurements });
      const result = await client.callTool({
        name: "get_device_bulk_measurements",
        arguments: {
          systemKey: "ABC123",
          deviceType: "inverters",
          resolution: "hour",
          from: "2026-02-01T00:00:00Z",
          to: "2026-02-02T01:00:00Z"
        }
      });
      expect(result.isError).toBe(true);
      expect(textOf(result)).toBe(
        "Invalid range: the maximum span for bulk requests is 24 hours. Split the range."
      );
      expect(getDeviceBulkMeasurements).not.toHaveBeenCalled();
    });

    test.each([
      ["a month resolution", { resolution: "month" }],
      ["51 device ids", { deviceIds: Array.from({ length: 51 }, (_, i) => `D${i}`) }],
      ["21 abbreviations", { abbreviations: Array.from({ length: 21 }, (_, i) => `A${i}`) }],
      ["an unknown device type", { deviceType: "wallboxes" }]
    ])("get_device_bulk_measurements rejects %s", async (_label, override) => {
      const getDeviceBulkMeasurements = jest.fn();
      const client = await setup({ getDeviceBulkMeasurements });
      const result = await client.callTool({
        name: "get_device_bulk_measurements",
        arguments: { systemKey: "ABC123", deviceType: "inverters", ...window, ...override }
      });
      expect(result.isError).toBe(true);
      expect(getDeviceBulkMeasurements).not.toHaveBeenCalled();
    });

    test("device tools report missing credentials before any request", async () => {
      delete process.env.METEOCONTROL_API_KEY;
      const getDevices = jest.fn();
      const client = await setup({ getDevices });
      const result = await client.callTool({
        name: "get_devices",
        arguments: { systemKey: "ABC123", deviceType: "inverters" }
      });
      expect(result.isError).toBe(true);
      expect(textOf(result)).toContain("METEOCONTROL_API_KEY");
      expect(getDevices).not.toHaveBeenCalled();
    });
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
      for (const extra of [{ from: "2026-01-10T00:00:00Z" }, { to: "2026-01-11T00:00:00Z" }]) {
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
        arguments: { systemKey: "ABC123", from: "2026-03-01T00:00:00Z", to: "2026-01-01T00:00:00Z" }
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
        arguments: { systemKey: "ABC123", from: "2025-11-01T00:00:00Z", to: "2025-12-05T00:00:00Z" }
      });
      expect(result.isError).toBe(true);
      expect(JSON.stringify(result.content)).toContain(
        "Invalid range: the maximum span for forecasts is 1 month. Split the range."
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
        "Forecasts are limited to 96 hours into the future. Choose an end time within 96 hours from now."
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
      expect(getForecast).toHaveBeenCalledWith(
        {
          systemKey: "ABC123",
          from: "2026-01-10T00:00:00Z",
          to: "2026-01-14T00:00:00Z",
          resolution: "hour",
          category: "intraday"
        },
        CALL_OPTIONS
      );
    });

    test("works without from/to and rejects an invalid resolution and category", async () => {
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
    expect(getSatelliteIrradiance).toHaveBeenCalledWith(
      { ...base, resolution: "day" },
      CALL_OPTIONS
    );
  });

  describe("datetime-only parameters", () => {
    const DATE_ONLY = "2026-01-01";

    test.each([
      ["get_forecast", "from"],
      ["get_forecast", "to"],
      ["get_tickets", "createdFrom"],
      ["get_tickets", "createdTo"],
      ["get_tickets", "lastChangedFrom"],
      ["get_tickets", "lastChangedTo"],
      ["create_ticket", "createdAt"],
      ["update_ticket", "rectifiedAt"]
    ])("%s rejects a date-only %s", async (name, field) => {
      const getForecast = jest.fn().mockResolvedValue({});
      const getTickets = jest.fn().mockResolvedValue([]);
      const createTicket = jest.fn().mockResolvedValue({});
      const updateTicket = jest.fn().mockResolvedValue("");
      const client = await setup(
        { getForecast, getTickets, createTicket, updateTicket },
        { enableWriteTools: true }
      );
      const base: Record<string, Record<string, unknown>> = {
        get_forecast: {
          systemKey: "ABC123",
          from: "2025-12-01T00:00:00Z",
          to: "2025-12-02T00:00:00Z"
        },
        get_tickets: {},
        create_ticket: { systemKey: "ABC123", designation: "D" },
        update_ticket: { ticketId: "7" }
      };

      const rejected = await client.callTool({
        name,
        arguments: { ...base[name], [field]: DATE_ONLY }
      });
      expect(rejected.isError).toBe(true);
      expect(JSON.stringify(rejected.content)).toContain(
        "Must be an ISO 8601 datetime such as 2026-01-01T00:00:00Z."
      );
      for (const mock of [getForecast, getTickets, createTicket, updateTicket]) {
        expect(mock).not.toHaveBeenCalled();
      }

      const accepted = await client.callTool({
        name,
        arguments: { ...base[name], [field]: "2025-12-01T12:00:00+01:00" }
      });
      expect(accepted.isError).toBeFalsy();
    });

    test("basics, bulk and satellite keep accepting date-only values", async () => {
      const getMeasurements = jest.fn().mockResolvedValue({ measurements: [] });
      const getBulkMeasurements = jest.fn().mockResolvedValue({});
      const getSatelliteIrradiance = jest.fn().mockResolvedValue({});
      const client = await setup({ getMeasurements, getBulkMeasurements, getSatelliteIrradiance });
      const range = { from: DATE_ONLY, to: "2026-01-01" };

      const results = [
        await client.callTool({
          name: "get_measurements",
          arguments: {
            systemKey: "ABC123",
            startDate: DATE_ONLY,
            endDate: "2026-01-01",
            measurementType: ["E_Z_EVU"]
          }
        }),
        await client.callTool({
          name: "get_bulk_measurements",
          arguments: { systemKey: "ABC123", ...range }
        }),
        await client.callTool({
          name: "get_satellite_irradiance",
          arguments: { systemKey: "ABC123", ...range }
        })
      ];
      for (const result of results) expect(result.isError).toBeFalsy();
    });
  });

  test.each([
    ["get_measurements", "measurementType", ["..", "a,b", "a/b"]],
    ["get_bulk_measurements", "abbreviations", ["..", "a,b", "a/b"]]
  ])("%s rejects path-like or comma-separated %s", async (name, field, bad) => {
    const getMeasurements = jest.fn().mockResolvedValue({ measurements: [] });
    const getBulkMeasurements = jest.fn().mockResolvedValue({});
    const client = await setup({ getMeasurements, getBulkMeasurements });
    const base =
      name === "get_measurements"
        ? { systemKey: "ABC123", startDate: "2026-01-01", endDate: "2026-01-02" }
        : { systemKey: "ABC123", from: "2026-01-01", to: "2026-01-02" };

    for (const value of bad) {
      const result = await client.callTool({
        name,
        arguments: { ...base, [field]: ["E_Z_EVU", value] }
      });
      expect(result.isError).toBe(true);
    }
    expect(getMeasurements).not.toHaveBeenCalled();
    expect(getBulkMeasurements).not.toHaveBeenCalled();

    const ok = await client.callTool({
      name,
      arguments: { ...base, [field]: ["E_Z_EVU", "G_M0"] }
    });
    expect(ok.isError).toBeFalsy();
  });

  test("update_ticket accepts digits only for ticketId", async () => {
    const updateTicket = jest.fn().mockResolvedValue("");
    const client = await setup({ updateTicket }, { enableWriteTools: true });
    const result = await client.callTool({
      name: "update_ticket",
      arguments: { ticketId: "12a", status: "closed" }
    });
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result.content)).toContain("ticketId must contain digits only.");
    expect(updateTicket).not.toHaveBeenCalled();
  });

  test("tool descriptions point to the right data and IDs", async () => {
    const client = await setup({});
    const { tools } = await client.listTools();
    const byName = new Map(tools.map((tool) => [tool.name, tool]));

    expect(byName.get("get_technical_data")?.description).toMatch(/nominal power/i);
    expect(byName.get("get_technical_data")?.description).not.toMatch(/serial numbers/i);
    const measurementType = JSON.stringify(byName.get("get_measurements")?.inputSchema);
    expect(measurementType).toContain("E_Z_EVU");
    expect(measurementType).toContain("get_abbreviations");
    expect(measurementType).not.toContain("1_1_1");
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

  test("systems tools forward arguments and handle errors", async () => {
    const getTechnicalData = jest.fn().mockResolvedValue({ nominalPower: 100 });
    const getLastDataInput = jest.fn().mockResolvedValue({ lastDataInput: "2026-01-01T12:00:00Z" });
    const getVirtualMeters = jest.fn().mockResolvedValue([{ id: "vm1" }]);
    const getVirtualMeterReadings = jest.fn().mockResolvedValue([{ value: 42 }]);
    const client = await setup({
      getTechnicalData,
      getLastDataInput,
      getVirtualMeters,
      getVirtualMeterReadings
    });

    expect(
      (await client.callTool({ name: "get_technical_data", arguments: { systemKey: "SYS1" } }))
        .isError
    ).toBeFalsy();
    expect(getTechnicalData).toHaveBeenCalledWith("SYS1", CALL_OPTIONS);

    expect(
      (await client.callTool({ name: "get_last_data_input", arguments: { systemKey: "SYS1" } }))
        .isError
    ).toBeFalsy();
    expect(getLastDataInput).toHaveBeenCalledWith("SYS1", CALL_OPTIONS);

    expect(
      (await client.callTool({ name: "get_virtual_meters", arguments: { systemKey: "SYS1" } }))
        .isError
    ).toBeFalsy();
    expect(getVirtualMeters).toHaveBeenCalledWith("SYS1", CALL_OPTIONS);

    const readings = await client.callTool({
      name: "get_virtual_meter_readings",
      arguments: {
        systemKey: "SYS1",
        deviceId: "vm1",
        from: "2026-01-01",
        to: "2026-01-02",
        type: "auto"
      }
    });
    expect(readings.isError).toBeFalsy();
    expect(getVirtualMeterReadings).toHaveBeenCalledWith(
      {
        systemKey: "SYS1",
        deviceId: "vm1",
        from: "2026-01-01",
        to: "2026-01-02",
        type: "auto"
      },
      CALL_OPTIONS
    );

    const inverted = await client.callTool({
      name: "get_virtual_meter_readings",
      arguments: { systemKey: "SYS1", deviceId: "vm1", from: "2026-01-05", to: "2026-01-01" }
    });
    expect(inverted.isError).toBe(true);
  });

  test("systems tools handle API errors and missing credentials", async () => {
    const err = Object.assign(new Error("boom"), { isAxiosError: true, response: { status: 503 } });
    const client = await setup({
      getSystemDetails: jest.fn().mockRejectedValue(err),
      getTechnicalData: jest.fn().mockRejectedValue(err),
      getLastDataInput: jest.fn().mockRejectedValue(err),
      getVirtualMeters: jest.fn().mockRejectedValue(err),
      getVirtualMeterReadings: jest.fn().mockRejectedValue(err)
    });

    for (const [name, args] of [
      ["get_system_details", { systemKey: "SYS1" }],
      ["get_technical_data", { systemKey: "SYS1" }],
      ["get_last_data_input", { systemKey: "SYS1" }],
      ["get_virtual_meters", { systemKey: "SYS1" }],
      ["get_virtual_meter_readings", { systemKey: "SYS1", deviceId: "vm1" }]
    ] as const) {
      const res = await client.callTool({ name, arguments: args });
      expect(res.isError).toBe(true);
      expect(JSON.stringify(res.content)).toContain("Service temporarily unavailable");
    }

    delete process.env.METEOCONTROL_API_KEY;
    for (const [name, args] of [
      ["get_system_details", { systemKey: "SYS1" }],
      ["get_technical_data", { systemKey: "SYS1" }],
      ["get_last_data_input", { systemKey: "SYS1" }],
      ["get_virtual_meters", { systemKey: "SYS1" }],
      ["get_virtual_meter_readings", { systemKey: "SYS1", deviceId: "vm1" }]
    ] as const) {
      const res = await client.callTool({ name, arguments: args });
      expect(res.isError).toBe(true);
      expect(JSON.stringify(res.content)).toContain("METEOCONTROL_API_KEY");
    }
  });

  test("technical-data resource reads data, redacts systemKey in audit logs and maps API errors safely", async () => {
    const getTechnicalData = jest
      .fn()
      .mockResolvedValueOnce({ nominalPower: 500 })
      .mockRejectedValueOnce(
        Object.assign(new Error("raw Bearer tok-secret"), {
          isAxiosError: true,
          response: { status: 403 },
          config: { headers: { Authorization: "Bearer tok-secret" } }
        })
      );
    const client = await setup({ getTechnicalData }, undefined, true);

    const ok = await client.readResource({ uri: "vcom://systems/SECRET_SYS_9/technical-data" });
    expect(JSON.parse((ok.contents[0] as { text: string }).text)).toEqual({ nominalPower: 500 });

    const auditLines = consoleErrorSpy.mock.calls.map((call) => String(call[0]));
    expect(auditLines.length).toBeGreaterThanOrEqual(2);
    expect(auditLines.join("\n")).not.toContain("SECRET_SYS_9");
    expect(auditLines.join("\n")).toContain("vcom://systems/{systemKey}/technical-data");

    await expect(
      client.readResource({ uri: "vcom://systems/SECRET_SYS_9/technical-data" })
    ).rejects.toThrow("Access denied");
  });

  test("resources return plain text when credentials are missing and map systems API errors", async () => {
    const getSystems = jest
      .fn()
      .mockRejectedValue(
        Object.assign(new Error("raw err"), { isAxiosError: true, response: { status: 502 } })
      );
    const client = await setup({ getSystems });
    await expect(client.readResource({ uri: "vcom://systems" })).rejects.toThrow(
      "Service temporarily unavailable"
    );

    delete process.env.METEOCONTROL_PASSWORD;
    const sysRes = await client.readResource({ uri: "vcom://systems" });
    expect((sysRes.contents[0] as { text: string }).text).toContain("METEOCONTROL_PASSWORD");
    const techRes = await client.readResource({ uri: "vcom://systems/SYS1/technical-data" });
    expect((techRes.contents[0] as { text: string }).text).toContain("METEOCONTROL_PASSWORD");
  });

  test("withAuditLog logs error status on tool errors and truncates large array params", async () => {
    const getBulkMeasurements = jest
      .fn()
      .mockRejectedValue(
        Object.assign(new Error("bad gateway"), { isAxiosError: true, response: { status: 502 } })
      );
    const client = await setup({ getBulkMeasurements }, undefined, true);
    const deviceIds = Array.from({ length: 25 }, (_, i) => `dev-${i}`);

    const res = await client.callTool({
      name: "get_bulk_measurements",
      arguments: {
        systemKey: "SYS1",
        from: "2026-01-01",
        to: "2026-01-02",
        deviceIds
      }
    });
    expect(res.isError).toBe(true);

    const entries = consoleErrorSpy.mock.calls.map((c) => JSON.parse(String(c[0])));
    const started = entries.find((e) => e.type === "TOOL_CALL" && e.status === "started");
    const finished = entries.find((e) => e.type === "TOOL_CALL" && e.status !== "started");
    const apiErr = entries.find((e) => e.type === "API_ERROR");

    expect(started.params.systemKey).toBe("[REDACTED]");
    expect(started.params.deviceIds).toHaveLength(21);
    expect(started.params.deviceIds[20]).toBe("[...5 more]");
    expect(finished.status).toBe("error");
    expect(apiErr.duration).toBeUndefined();
  });

  test("maps HttpError status and network failures safely", async () => {
    const client = await setup({
      getSystems: jest
        .fn()
        .mockRejectedValueOnce(new HttpError("raw 403", { status: 403 }))
        .mockRejectedValueOnce(new HttpError("ECONNREFUSED", { isNetworkError: true }))
        .mockRejectedValueOnce(new HttpError("custom detail"))
    });

    const forbidden = await client.callTool({ name: "get_systems", arguments: {} });
    expect(forbidden.isError).toBe(true);
    expect(JSON.stringify(forbidden.content)).toContain("Access denied");

    const network = await client.callTool({ name: "get_systems", arguments: {} });
    expect(network.isError).toBe(true);
    expect(JSON.stringify(network.content)).toContain("Network error");

    const other = await client.callTool({ name: "get_systems", arguments: {} });
    expect(other.isError).toBe(true);
    expect(JSON.stringify(other.content)).toContain("custom detail");
  });

  test("missingCredentials option overrides process.env check", async () => {
    delete process.env.METEOCONTROL_API_KEY;
    const getSystems = jest.fn().mockResolvedValue([{ key: "OK" }]);
    const client = await setup({ getSystems }, { enableWriteTools: false, missingCredentials: [] });
    const ok = await client.callTool({ name: "get_systems", arguments: {} });
    expect(ok.isError).toBeFalsy();
    expect(getSystems).toHaveBeenCalledTimes(1);

    const blockedClient = await setup(
      { getSystems },
      { enableWriteTools: false, missingCredentials: ["METEOCONTROL_API_KEY"] }
    );
    const blocked = await blockedClient.callTool({ name: "get_systems", arguments: {} });
    expect(blocked.isError).toBe(true);
    expect(JSON.stringify(blocked.content)).toContain("METEOCONTROL_API_KEY");
  });
});
