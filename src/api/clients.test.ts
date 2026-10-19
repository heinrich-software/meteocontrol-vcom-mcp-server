import { CACHE_TTL_MS } from "./cacheTtl";
import { HttpSession } from "./HttpSession";
import { MeasurementsClient } from "./MeasurementsClient";
import { SystemsClient } from "./SystemsClient";
import { TicketsClient } from "./TicketsClient";

const CACHE_OPTIONS: Record<string, { cacheTtlMs: number }> = {
  getSystems: { cacheTtlMs: CACHE_TTL_MS.systems },
  getSystemDetails: { cacheTtlMs: CACHE_TTL_MS.systemDetails },
  getTechnicalData: { cacheTtlMs: CACHE_TTL_MS.technicalData },
  getBasicsAbbreviations: { cacheTtlMs: CACHE_TTL_MS.abbreviations }
};

function createSession(data: unknown = { ok: true }) {
  const get = jest.fn().mockResolvedValue({ data });
  return { get, session: { get } as unknown as HttpSession };
}

describe("SystemsClient", () => {
  it.each([
    ["getSystems", [], "/systems", {}],
    ["getSystemDetails", [{ systemKey: "A B" }], "/systems/A%20B", {}],
    ["getSystemObject", ["A/B"], "/systems/A%2FB", {}],
    ["getTechnicalData", ["ABC12"], "/systems/ABC12/technical-data", {}],
    ["getLastDataInput", ["ABC12"], "/systems/ABC12/technical-data/last-data-input", {}]
  ] as const)("%s requests the expected path", async (method, args, path, params) => {
    const { get, session } = createSession({ result: method });
    const client = new SystemsClient(session) as unknown as Record<
      string,
      (...a: unknown[]) => Promise<unknown>
    >;

    const result = await client[method](...args);

    expect(get).toHaveBeenCalledWith(path, params, CACHE_OPTIONS[method] ?? {});
    expect(result).toEqual({ result: method });
  });
});

describe("TicketsClient tickets", () => {
  it("getTickets maps filters to VCOM query parameters", async () => {
    const { get, session } = createSession([{ id: "1" }]);

    const result = await new TicketsClient(session).getTickets({
      systemKey: "ABC12",
      status: ["open", "assigned"],
      priority: ["high", "urgent"],
      severity: ["normal", "critical"],
      assignee: "jdoe",
      createdFrom: "2026-01-01",
      createdTo: "2026-01-31",
      lastChangedFrom: "2026-02-01",
      lastChangedTo: "2026-02-28"
    });

    expect(get).toHaveBeenCalledWith(
      "/tickets",
      {
        systemKey: "ABC12",
        status: "open,assigned",
        priority: "high,urgent",
        severity: "normal,critical",
        assignee: "jdoe",
        "createdAt[from]": "2026-01-01",
        "createdAt[to]": "2026-01-31",
        "lastChangedAt[from]": "2026-02-01",
        "lastChangedAt[to]": "2026-02-28"
      },
      {}
    );
    expect(result).toEqual([{ id: "1" }]);
  });

  it("getTickets omits unset filters", async () => {
    const { get, session } = createSession([]);

    await new TicketsClient(session).getTickets({});

    expect(get).toHaveBeenCalledWith("/tickets", {}, {});
  });

  it("createTicket posts only the set fields", async () => {
    const post = jest.fn().mockResolvedValue({ data: { ticketId: "9" } });
    const session = { post } as unknown as HttpSession;

    const result = await new TicketsClient(session).createTicket({
      systemKey: "ABC12",
      designation: "D",
      createdAt: "2026-01-01T00:00:00.000Z",
      description: undefined
    });

    expect(post).toHaveBeenCalledWith("/tickets", {
      systemKey: "ABC12",
      designation: "D",
      createdAt: "2026-01-01T00:00:00.000Z"
    });
    expect(Object.keys(post.mock.calls[0][1])).not.toContain("description");
    expect(result).toEqual({ ticketId: "9" });
  });

  it("updateTicket patches the encoded id without undefined keys", async () => {
    const patch = jest.fn().mockResolvedValue({ data: "" });
    const session = { patch } as unknown as HttpSession;

    await new TicketsClient(session).updateTicket({
      ticketId: "a/1",
      designation: "New",
      summary: undefined
    });

    expect(patch).toHaveBeenCalledWith("/tickets/a%2F1", { designation: "New" });
    expect(Object.keys(patch.mock.calls[0][1])).toEqual(["designation"]);
  });
});

describe("TicketsClient virtual meters", () => {
  it("getVirtualMeter encodes system key and device id", async () => {
    const { get, session } = createSession({ id: "d1" });

    const result = await new TicketsClient(session).getVirtualMeter("SYS 1", "d/1");

    expect(get).toHaveBeenCalledWith("/systems/SYS%201/virtual-meters/d%2F1", {}, {});
    expect(result).toEqual({ id: "d1" });
  });

  it("getVirtualMeterReadings passes range and type", async () => {
    const { get, session } = createSession([{ value: 1 }]);

    const result = await new TicketsClient(session).getVirtualMeterReadings({
      systemKey: "SYS1",
      deviceId: "D1",
      from: "2026-01-01",
      to: "2026-01-02",
      type: "manual"
    });

    expect(get).toHaveBeenCalledWith(
      "/systems/SYS1/virtual-meters/D1/readings",
      {
        from: "2026-01-01",
        to: "2026-01-02",
        type: "manual"
      },
      {}
    );
    expect(result).toEqual([{ value: 1 }]);
  });
});

describe("MeasurementsClient", () => {
  const range = { from: "2026-01-01T00:00:00+00:00", to: "2026-01-02T00:00:00+00:00" };

  it("getAbbreviationMeasurements joins encoded ids", async () => {
    const { get, session } = createSession({ data: [] });

    const result = await new MeasurementsClient(session).getAbbreviationMeasurements({
      abbreviationIds: ["E_Z_EVU", "G M"],
      ...range,
      resolution: "day"
    });

    expect(get).toHaveBeenCalledWith(
      "/systems/abbreviations/E_Z_EVU,G%20M/measurements",
      {
        ...range,
        resolution: "day"
      },
      {}
    );
    expect(result).toEqual({ data: [] });
  });

  describe("getMeasurements", () => {
    function sessionFor(payloads: (types: string[]) => unknown) {
      const get = jest.fn(async (path: string) => {
        const ids = decodeURIComponent(path.split("/abbreviations/")[1].split("/measurements")[0]);
        return { data: payloads(ids.split(",")) };
      });
      return { get, session: { get } as unknown as HttpSession };
    }

    it("requests the per-system basics endpoint and converts values to numbers or null", async () => {
      const { get, session } = createSession({
        data: {
          E_Z_EVU: [
            { timestamp: "t1", value: "1.5" },
            { timestamp: "t2", value: 2, interval: 300 },
            { timestamp: "t3", value: "" },
            { timestamp: "t4", value: "abc" },
            { timestamp: "t5", value: null },
            { timestamp: "t6", value: Infinity }
          ]
        }
      });

      const result = await new MeasurementsClient(session).getMeasurements({
        systemKey: "SYS1",
        startDate: range.from,
        endDate: range.to,
        measurementType: ["E_Z_EVU"],
        resolution: "hour"
      });

      expect(get).toHaveBeenCalledWith(
        "/systems/SYS1/basics/abbreviations/E_Z_EVU/measurements",
        { ...range, resolution: "hour" },
        {}
      );
      expect(result.measurements).toEqual([
        { timestamp: "t1", type: "E_Z_EVU", value: 1.5, systemKey: "SYS1" },
        { timestamp: "t2", type: "E_Z_EVU", value: 2, systemKey: "SYS1" },
        { timestamp: "t3", type: "E_Z_EVU", value: null, systemKey: "SYS1" },
        { timestamp: "t4", type: "E_Z_EVU", value: null, systemKey: "SYS1" },
        { timestamp: "t5", type: "E_Z_EVU", value: null, systemKey: "SYS1" },
        { timestamp: "t6", type: "E_Z_EVU", value: null, systemKey: "SYS1" }
      ]);
    });

    it("chunks 12 types into 3 basics calls", async () => {
      const types = Array.from({ length: 12 }, (_, i) => `A${i + 1}`);
      const { get, session } = sessionFor((ids) => ({
        data: Object.fromEntries(ids.map((id) => [id, [{ timestamp: `t-${id}`, value: 1 }]]))
      }));

      const result = await new MeasurementsClient(session).getMeasurements({
        systemKey: "S1",
        startDate: range.from,
        endDate: range.to,
        measurementType: types
      });

      expect(get.mock.calls.map((call) => call[0]).sort()).toEqual([
        "/systems/S1/basics/abbreviations/A1,A2,A3,A4,A5/measurements",
        "/systems/S1/basics/abbreviations/A11,A12/measurements",
        "/systems/S1/basics/abbreviations/A6,A7,A8,A9,A10/measurements"
      ]);
      expect(result.measurements.map((m) => m.type)).toEqual(types);
    });

    it("merges by requested type order, then by returned timestamp order", async () => {
      const { session } = sessionFor(() => ({
        data: {
          B: [
            { timestamp: "t2", value: 22 },
            { timestamp: "t1", value: 21 }
          ],
          A: [{ timestamp: "t1", value: 11 }]
        }
      }));

      const result = await new MeasurementsClient(session).getMeasurements({
        systemKey: "S1",
        startDate: range.from,
        endDate: range.to,
        measurementType: ["B", "A"]
      });

      expect(result.measurements.map((m) => `${m.type}:${m.timestamp}`)).toEqual([
        "B:t2",
        "B:t1",
        "A:t1"
      ]);
    });

    it("encodes each id and skips types missing from the response", async () => {
      const { get, session } = createSession({ data: { "A/1": [{ timestamp: "t", value: 1 }] } });

      const result = await new MeasurementsClient(session).getMeasurements({
        systemKey: "S 1",
        startDate: range.from,
        endDate: range.to,
        measurementType: ["A/1", "B C"]
      });

      expect(get).toHaveBeenCalledWith(
        "/systems/S%201/basics/abbreviations/A%2F1,B%20C/measurements",
        range,
        {}
      );
      expect(result.measurements).toEqual([
        { timestamp: "t", type: "A/1", value: 1, systemKey: "S 1" }
      ]);
    });

    it("returns no points for a response without a data object", async () => {
      const { session } = createSession({ data: "nope" });

      const result = await new MeasurementsClient(session).getMeasurements({
        systemKey: "SYS1",
        startDate: range.from,
        endDate: range.to,
        measurementType: ["A", "B"]
      });

      expect(result).toEqual({ measurements: [] });
    });
  });

  it("getBulkMeasurements joins abbreviations and deviceIds", async () => {
    const { get, session } = createSession({ "2026-01-01T00:00:00Z": { G_M0: 1 } });

    const result = await new MeasurementsClient(session).getBulkMeasurements({
      systemKey: "S 1",
      ...range,
      resolution: "hour",
      abbreviations: ["G_M0", "E_Z_EVU"],
      deviceIds: ["D1", "D2"]
    });

    expect(get).toHaveBeenCalledWith(
      "/systems/S%201/bulk/measurements",
      {
        ...range,
        resolution: "hour",
        abbreviations: "G_M0,E_Z_EVU",
        deviceIds: "D1,D2"
      },
      {}
    );
    expect(result).toEqual({ "2026-01-01T00:00:00Z": { G_M0: 1 } });
  });

  it.each([
    ["getBasicsAbbreviations", ["S1"], "/systems/S1/basics/abbreviations", {}],
    ["getBasicsAbbreviationInfo", ["S1", "A/1"], "/systems/S1/basics/abbreviations/A%2F1", {}],
    [
      "getBasicsAbbreviationMeasurements",
      [{ systemKey: "S1", abbreviationId: "A1", ...range, resolution: "day", includeInterval: 1 }],
      "/systems/S1/basics/abbreviations/A1/measurements",
      { ...range, resolution: "day", includeInterval: 1 }
    ],
    [
      "getBasicsBulkMeasurements",
      [{ systemKey: "S1", ...range, format: "csv", abbreviations: "A1,A2", precision: 2 }],
      "/systems/S1/basics/bulk/measurements",
      {
        ...range,
        format: "csv",
        abbreviations: "A1,A2",
        includeInterval: undefined,
        delimiter: undefined,
        lineBreak: undefined,
        decimalPoint: undefined,
        emptyPlaceholder: undefined,
        precision: 2
      }
    ],
    ["getCalculationsAbbreviations", ["S1"], "/systems/S1/calculations/abbreviations", {}],
    [
      "getCalculationsAbbreviationInfo",
      ["S1", "A1"],
      "/systems/S1/calculations/abbreviations/A1",
      {}
    ],
    [
      "getCalculationsAbbreviationMeasurements",
      [{ systemKey: "S1", abbreviationId: "A1", ...range, resolution: "month" }],
      "/systems/S1/calculations/abbreviations/A1/measurements",
      { ...range, resolution: "month" }
    ],
    [
      "getCalculationsBulkMeasurements",
      [{ systemKey: "S1", ...range, format: "json", decimalPoint: "," }],
      "/systems/S1/calculations/bulk/measurements",
      {
        ...range,
        format: "json",
        abbreviations: undefined,
        delimiter: undefined,
        lineBreak: undefined,
        decimalPoint: ",",
        emptyPlaceholder: undefined,
        precision: undefined
      }
    ],
    [
      "getCalculationsSimulation",
      [{ systemKey: "S1", ...range, resolution: "day", considerPowerControl: true }],
      "/systems/S1/calculations/simulation",
      { ...range, resolution: "day", considerPowerControl: true }
    ],
    [
      "getSatelliteIrradiance",
      [{ systemKey: "S1", ...range, resolution: "day" }],
      "/systems/S1/satellite/irradiance",
      { ...range, resolution: "day" }
    ],
    [
      "getForecastYieldSpecificEnergy",
      [{ systemKey: "S1", ...range }],
      "/systems/S1/forecasts/yield/specific-energy",
      range
    ],
    [
      "getForecast",
      [
        {
          systemKey: "S1",
          from: "2026-02-01T00:00:00Z",
          to: "2026-02-02T00:00:00Z",
          resolution: "hour",
          category: "intraday"
        }
      ],
      "/systems/S1/forecasts/forecast",
      {
        from: "2026-02-01T00:00:00Z",
        to: "2026-02-02T00:00:00Z",
        format: "json",
        resolution: "hour",
        timezone: undefined,
        category: "intraday"
      }
    ]
  ] as const)("%s requests the expected path and params", async (method, args, path, params) => {
    const { get, session } = createSession({ result: method });
    const client = new MeasurementsClient(session) as unknown as Record<
      string,
      (...a: unknown[]) => Promise<unknown>
    >;

    const result = await client[method](...args);

    expect(get).toHaveBeenCalledWith(path, params, CACHE_OPTIONS[method] ?? {});
    expect(result).toEqual({ result: method });
  });
});
