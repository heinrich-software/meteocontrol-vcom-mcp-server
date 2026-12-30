import { CACHE_TTL_MS } from "./cacheTtl";
import { AlarmsClient } from "./AlarmsClient";
import { AnalyticsClient } from "./AnalyticsClient";
import { DevicesClient } from "./DevicesClient";
import { HttpSession } from "./HttpSession";
import { MeasurementsClient } from "./MeasurementsClient";
import { PortfolioClient } from "./PortfolioClient";
import { SystemsClient } from "./SystemsClient";
import { TicketsClient } from "./TicketsClient";

const CACHE_OPTIONS: Record<string, { cacheTtlMs: number }> = {
  getSystems: { cacheTtlMs: CACHE_TTL_MS.systems },
  getSystemDetails: { cacheTtlMs: CACHE_TTL_MS.systemDetails },
  getTechnicalData: { cacheTtlMs: CACHE_TTL_MS.technicalData },
  getBasicsAbbreviations: { cacheTtlMs: CACHE_TTL_MS.abbreviations },
  getCalculationAbbreviations: { cacheTtlMs: CACHE_TTL_MS.calculationAbbreviations }
};

function createSession(data: unknown = { ok: true }) {
  const get = jest.fn().mockResolvedValue({ data });
  return { get, session: { get } as unknown as HttpSession };
}

describe("SystemsClient", () => {
  it.each([
    ["getSystems", [], "/systems", {}],
    ["getSystemDetails", [{ systemKey: "A B" }], "/systems/A%20B", {}],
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

    expect(post).toHaveBeenCalledWith(
      "/tickets",
      { systemKey: "ABC12", designation: "D", createdAt: "2026-01-01T00:00:00.000Z" },
      { signal: undefined }
    );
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

    expect(patch).toHaveBeenCalledWith(
      "/tickets/a%2F1",
      { designation: "New" },
      { signal: undefined }
    );
    expect(Object.keys(patch.mock.calls[0][1])).toEqual(["designation"]);
  });
});

describe("TicketsClient virtual meters", () => {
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
            { timestamp: "t6", value: Infinity },
            { timestamp: "t7", value: "123abc" },
            { timestamp: "t8", value: "2026-01-01" }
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
        { timestamp: "t6", type: "E_Z_EVU", value: null, systemKey: "SYS1" },
        { timestamp: "t7", type: "E_Z_EVU", value: null, systemKey: "SYS1" },
        { timestamp: "t8", type: "E_Z_EVU", value: null, systemKey: "SYS1" }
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

    it("requests chunks one after another in order", async () => {
      const types = Array.from({ length: 11 }, (_, i) => `A${i + 1}`);
      let running = 0;
      let maxRunning = 0;
      const paths: string[] = [];
      const get = jest.fn(async (path: string) => {
        paths.push(path);
        running += 1;
        maxRunning = Math.max(maxRunning, running);
        await Promise.resolve();
        running -= 1;
        return { data: { data: {} } };
      });

      await new MeasurementsClient({ get } as unknown as HttpSession).getMeasurements({
        systemKey: "S1",
        startDate: range.from,
        endDate: range.to,
        measurementType: types
      });

      expect(maxRunning).toBe(1);
      expect(paths).toEqual([
        "/systems/S1/basics/abbreviations/A1,A2,A3,A4,A5/measurements",
        "/systems/S1/basics/abbreviations/A6,A7,A8,A9,A10/measurements",
        "/systems/S1/basics/abbreviations/A11/measurements"
      ]);
    });

    it("stops at the first failing chunk without requesting the rest", async () => {
      const failure = new Error("boom");
      const get = jest.fn().mockRejectedValueOnce(failure).mockResolvedValue({ data: {} });
      const types = Array.from({ length: 12 }, (_, i) => `A${i + 1}`);

      await expect(
        new MeasurementsClient({ get } as unknown as HttpSession).getMeasurements({
          systemKey: "S1",
          startDate: range.from,
          endDate: range.to,
          measurementType: types
        })
      ).rejects.toBe(failure);

      expect(get).toHaveBeenCalledTimes(1);
    });

    it("requests the calculations endpoint when source is calculations", async () => {
      const { get, session } = createSession({
        data: { PR: [{ timestamp: "t1", value: 82.3 }] }
      });

      const result = await new MeasurementsClient(session).getMeasurements({
        systemKey: "SYS1",
        startDate: range.from,
        endDate: range.to,
        measurementType: ["PR"],
        resolution: "month",
        source: "calculations"
      });

      expect(get).toHaveBeenCalledWith(
        "/systems/SYS1/calculations/abbreviations/PR/measurements",
        { ...range, resolution: "month" },
        {}
      );
      expect(result.measurements).toEqual([
        { timestamp: "t1", type: "PR", value: 82.3, systemKey: "SYS1" }
      ]);
    });

    it("chunks calculations requests like basics requests", async () => {
      const types = Array.from({ length: 6 }, (_, i) => `C${i + 1}`);
      const { get, session } = sessionFor(() => ({ data: {} }));

      await new MeasurementsClient(session).getMeasurements({
        systemKey: "S1",
        startDate: range.from,
        endDate: range.to,
        measurementType: types,
        source: "calculations"
      });

      expect(get.mock.calls.map((call) => call[0])).toEqual([
        "/systems/S1/calculations/abbreviations/C1,C2,C3,C4,C5/measurements",
        "/systems/S1/calculations/abbreviations/C6/measurements"
      ]);
    });

    it("skips null and non-object elements inside a measurement array", async () => {
      const { session } = createSession({
        data: {
          A: [null, 5, "x", { timestamp: "t1", value: 1 }, undefined]
        }
      });

      const result = await new MeasurementsClient(session).getMeasurements({
        systemKey: "S1",
        startDate: range.from,
        endDate: range.to,
        measurementType: ["A"]
      });

      expect(result.measurements).toEqual([
        { timestamp: "t1", type: "A", value: 1, systemKey: "S1" }
      ]);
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
    ["getCalculationAbbreviations", ["S1"], "/systems/S1/calculations/abbreviations", {}],
    [
      "getSatelliteIrradiance",
      [{ systemKey: "S1", ...range, resolution: "day" }],
      "/systems/S1/satellite/irradiance",
      { ...range, resolution: "day" }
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

describe("DevicesClient", () => {
  const range = { from: "2026-01-01T00:00:00+00:00", to: "2026-01-01T06:00:00+00:00" };

  it.each([
    ["inverters", "/systems/SYS1/inverters"],
    ["statuses", "/systems/SYS1/statuses"],
    ["power-plant-controllers", "/systems/SYS1/power-plant-controllers"]
  ] as const)("getDevices lists %s with the devices cache TTL", async (type, path) => {
    const { get, session } = createSession([{ id: "1" }]);

    const result = await new DevicesClient(session).getDevices("SYS1", type);

    expect(get).toHaveBeenCalledWith(path, {}, { cacheTtlMs: CACHE_TTL_MS.devices });
    expect(result).toEqual([{ id: "1" }]);
  });

  it("getDevice encodes the device id and caches with the devices TTL", async () => {
    const { get, session } = createSession({ id: "Id12345.1" });

    const result = await new DevicesClient(session).getDevice("SYS1", "inverters", "Id12345.1");

    expect(get).toHaveBeenCalledWith(
      "/systems/SYS1/inverters/Id12345.1",
      {},
      { cacheTtlMs: CACHE_TTL_MS.devices }
    );
    expect(result).toEqual({ id: "Id12345.1" });
  });

  it("getDevice encodes special characters in system key and device id", async () => {
    const { get, session } = createSession({});

    await new DevicesClient(session).getDevice("A B", "statuses", "a/1");

    expect(get).toHaveBeenCalledWith(
      "/systems/A%20B/statuses/a%2F1",
      {},
      { cacheTtlMs: CACHE_TTL_MS.devices }
    );
  });

  it("getDeviceAbbreviations uses the abbreviations cache TTL", async () => {
    const { get, session } = createSession(["P_AC"]);

    const result = await new DevicesClient(session).getDeviceAbbreviations(
      "SYS1",
      "inverters",
      "Id12345.1"
    );

    expect(get).toHaveBeenCalledWith(
      "/systems/SYS1/inverters/Id12345.1/abbreviations",
      {},
      { cacheTtlMs: CACHE_TTL_MS.deviceAbbreviations }
    );
    expect(result).toEqual(["P_AC"]);
  });

  it("getDeviceMeasurements joins device ids and abbreviations", async () => {
    const { get, session } = createSession({ data: {} });

    const result = await new DevicesClient(session).getDeviceMeasurements({
      systemKey: "SYS1",
      type: "inverters",
      deviceIds: ["Id12345.1", "Id12345.2"],
      abbreviations: ["P_AC", "E_INT"],
      ...range,
      resolution: "hour"
    });

    expect(get).toHaveBeenCalledWith(
      "/systems/SYS1/inverters/Id12345.1,Id12345.2/abbreviations/P_AC,E_INT/measurements",
      { ...range, resolution: "hour" },
      {}
    );
    expect(result).toEqual({ data: {} });
  });

  it("getDeviceMeasurements for statuses sends no resolution", async () => {
    const { get, session } = createSession({});

    await new DevicesClient(session).getDeviceMeasurements({
      systemKey: "SYS1",
      type: "statuses",
      deviceIds: ["10001"],
      abbreviations: ["STATE"],
      ...range
    });

    expect(get.mock.calls[0][0]).toBe(
      "/systems/SYS1/statuses/10001/abbreviations/STATE/measurements"
    );
    const params = get.mock.calls[0][1] as Record<string, unknown>;
    expect(params).toEqual(range);
    expect(Object.keys(params)).not.toContain("resolution");
  });

  it("getDeviceBulkMeasurements joins the optional filters", async () => {
    const { get, session } = createSession({ t: {} });

    const result = await new DevicesClient(session).getDeviceBulkMeasurements({
      systemKey: "SYS1",
      type: "sensors",
      ...range,
      resolution: "minute",
      deviceIds: ["S1", "S2"],
      abbreviations: ["G_M0", "T_U"]
    });

    expect(get).toHaveBeenCalledWith(
      "/systems/SYS1/sensors/bulk/measurements",
      { ...range, resolution: "minute", deviceIds: "S1,S2", abbreviations: "G_M0,T_U" },
      {}
    );
    expect(result).toEqual({ t: {} });
  });

  it("getDeviceBulkMeasurements omits unset filters", async () => {
    const { get, session } = createSession({});

    await new DevicesClient(session).getDeviceBulkMeasurements({
      systemKey: "SYS1",
      type: "statuses",
      ...range
    });

    const params = get.mock.calls[0][1] as Record<string, unknown>;
    expect(params).toEqual(range);
    expect(Object.values(params)).not.toContain(undefined);
  });

  it("forwards the abort signal", async () => {
    const { get, session } = createSession({});
    const signal = new AbortController().signal;

    await new DevicesClient(session).getDevices("SYS1", "meters", { signal });

    expect(get).toHaveBeenCalledWith(
      "/systems/SYS1/meters",
      {},
      { cacheTtlMs: CACHE_TTL_MS.devices, signal }
    );
  });
});

describe("AnalyticsClient", () => {
  const range = { from: "2026-02-01T00:00:00+01:00", to: "2026-02-01T23:59:59+01:00" };

  it("getSimulation requests the simulation endpoint", async () => {
    const { get, session } = createSession({ data: [{ timestamp: "t", expected: 2.5 }] });

    const result = await new AnalyticsClient(session).getSimulation({
      systemKey: "S 1",
      ...range,
      resolution: "day",
      considerPowerControl: false
    });

    expect(get).toHaveBeenCalledWith(
      "/systems/S%201/calculations/simulation",
      { ...range, resolution: "day", considerPowerControl: false },
      {}
    );
    expect(result).toEqual({ data: [{ timestamp: "t", expected: 2.5 }] });
  });

  it("getSimulation omits unset optional parameters", async () => {
    const { get, session } = createSession();

    await new AnalyticsClient(session).getSimulation({ systemKey: "S1", ...range });

    expect(get).toHaveBeenCalledWith("/systems/S1/calculations/simulation", range, {});
  });

  it("getInverterPr joins device IDs and forwards the signal", async () => {
    const { get, session } = createSession({ data: {} });
    const { signal } = new AbortController();

    await new AnalyticsClient(session).getInverterPr(
      {
        systemKey: "S1",
        from: "2026-01-01",
        to: "2026-01-03",
        deviceIds: ["Id1.1", "Id1.2"],
        resolution: "month"
      },
      { signal }
    );

    expect(get).toHaveBeenCalledWith(
      "/systems/S1/inverters/pr",
      { from: "2026-01-01", to: "2026-01-03", deviceIds: "Id1.1,Id1.2", resolution: "month" },
      { signal }
    );
  });

  it.each(["pr", "availability"] as const)(
    "getKpiTargets(%s) requests the targets with the KPI cache TTL",
    async (kind) => {
      const { get, session } = createSession([85, 86]);
      const { signal } = new AbortController();

      const result = await new AnalyticsClient(session).getKpiTargets(
        { systemKey: "S 1", kind },
        { signal }
      );

      expect(get).toHaveBeenCalledWith(
        `/systems/S%201/kpi-targets/${kind}`,
        {},
        { cacheTtlMs: CACHE_TTL_MS.kpiTargets, signal }
      );
      expect(result).toEqual([85, 86]);
    }
  );

  it.each(["co2", "tree"] as const)(
    "getEnvironmentalSavings(%s) passes the optional range and resolution",
    async (kind) => {
      const { get, session } = createSession([]);

      await new AnalyticsClient(session).getEnvironmentalSavings({
        systemKey: "S1",
        kind,
        ...range,
        resolution: "month"
      });

      expect(get).toHaveBeenCalledWith(
        `/systems/S1/environmental-savings/${kind}`,
        { ...range, resolution: "month" },
        {}
      );
    }
  );

  it("getEnvironmentalSavings omits unset parameters for the lifetime value", async () => {
    const { get, session } = createSession([]);

    await new AnalyticsClient(session).getEnvironmentalSavings({ systemKey: "S1", kind: "co2" });

    expect(get).toHaveBeenCalledWith("/systems/S1/environmental-savings/co2", {}, {});
  });

  it.each([
    ["forecast", "/systems/S1/forecasts/yield/specific-energy"],
    ["alternative", "/systems/S1/forecasts/alternative-yield/specific-energy"]
  ] as const)("getYieldProjection(%s) requests %s", async (kind, path) => {
    const { get, session } = createSession([]);
    const { signal } = new AbortController();

    await new AnalyticsClient(session).getYieldProjection(
      { systemKey: "S1", kind, ...range },
      { signal }
    );

    expect(get).toHaveBeenCalledWith(path, range, { signal });
  });
});

describe("PortfolioClient", () => {
  it("getPortfolioAbbreviations requests the list with the portfolio cache TTL", async () => {
    const { get, session } = createSession([{ abbreviationId: "E_Z_EVU" }]);
    const { signal } = new AbortController();

    const result = await new PortfolioClient(session).getPortfolioAbbreviations({ signal });

    expect(get).toHaveBeenCalledWith(
      "/systems/abbreviations",
      {},
      { cacheTtlMs: CACHE_TTL_MS.portfolioAbbreviations, signal }
    );
    expect(result).toEqual([{ abbreviationId: "E_Z_EVU" }]);
  });

  it("getPortfolioAbbreviations works without call options", async () => {
    const { get, session } = createSession([]);

    await new PortfolioClient(session).getPortfolioAbbreviations();

    expect(get).toHaveBeenCalledWith(
      "/systems/abbreviations",
      {},
      { cacheTtlMs: CACHE_TTL_MS.portfolioAbbreviations }
    );
  });

  it("getPortfolioMeasurements joins and encodes the abbreviation IDs", async () => {
    const data = [{ systemKey: "ABCDE", E_Z_EVU: [{ timestamp: "t", value: "52.182" }] }];
    const { get, session } = createSession(data);
    const { signal } = new AbortController();

    const result = await new PortfolioClient(session).getPortfolioMeasurements(
      {
        abbreviations: ["E_Z_EVU", "A/B"],
        from: "2026-02-01",
        to: "2026-02-03",
        resolution: "day"
      },
      { signal }
    );

    expect(get).toHaveBeenCalledWith(
      "/systems/abbreviations/E_Z_EVU,A%2FB/measurements",
      { from: "2026-02-01", to: "2026-02-03", resolution: "day" },
      { signal }
    );
    expect(result).toEqual(data);
  });

  it("getPortfolioMeasurements omits an unset resolution", async () => {
    const { get, session } = createSession([]);

    await new PortfolioClient(session).getPortfolioMeasurements({
      abbreviations: ["E_Z_EVU"],
      from: "2026-02-01",
      to: "2026-02-03"
    });

    expect(get).toHaveBeenCalledWith(
      "/systems/abbreviations/E_Z_EVU/measurements",
      { from: "2026-02-01", to: "2026-02-03" },
      {}
    );
  });
});

describe("AlarmsClient", () => {
  it("getAlarms maps filters to literal VCOM keys and comma-joins arrays", async () => {
    const { get, session } = createSession([{ id: 1 }]);
    const signal = new AbortController().signal;

    const result = await new AlarmsClient(session).getAlarms(
      {
        systemKey: ["ABC12", "XYZ99"],
        status: ["open", "closed"],
        severity: ["high", "critical"],
        alarmType: ["total-outage", "misproduction"],
        componentType: ["inverter", "system"],
        ticketIds: ["123", "456"],
        createdFrom: "2026-01-01T00:00:00Z",
        createdTo: "2026-01-31T23:59:59Z",
        lastChangedFrom: "2026-02-01T00:00:00Z",
        lastChangedTo: "2026-02-28T23:59:59Z",
        startedFrom: "2026-03-01T00:00:00Z",
        startedTo: "2026-03-31T23:59:59Z"
      },
      { signal }
    );

    expect(get).toHaveBeenCalledWith(
      "/alarms",
      {
        systemKey: "ABC12,XYZ99",
        status: "open,closed",
        severity: "high,critical",
        alarmType: "total-outage,misproduction",
        componentType: "inverter,system",
        ticketId: "123,456",
        "createdAt[from]": "2026-01-01T00:00:00Z",
        "createdAt[to]": "2026-01-31T23:59:59Z",
        "lastChangedAt[from]": "2026-02-01T00:00:00Z",
        "lastChangedAt[to]": "2026-02-28T23:59:59Z",
        "startedAt[from]": "2026-03-01T00:00:00Z",
        "startedAt[to]": "2026-03-31T23:59:59Z"
      },
      { signal }
    );
    expect(result).toEqual([{ id: 1 }]);
  });

  it("getAlarms omits unset filters", async () => {
    const { get, session } = createSession([]);

    await new AlarmsClient(session).getAlarms({});

    expect(get).toHaveBeenCalledWith("/alarms", {}, {});
    expect(Object.keys(get.mock.calls[0][1])).toEqual([]);
  });

  it("getAlarm requests the encoded alarm path", async () => {
    const { get, session } = createSession({ id: 789 });

    const result = await new AlarmsClient(session).getAlarm("789");

    expect(get).toHaveBeenCalledWith("/alarms/789", {}, {});
    expect(result).toEqual({ id: 789 });
  });
});

describe("TicketsClient details", () => {
  it.each([
    ["getTicket", "/tickets/123"],
    ["getTicketComments", "/tickets/123/comments"],
    ["getTicketHistory", "/tickets/123/histories"],
    ["getTicketOutage", "/tickets/123/outage"],
    ["getTicketYieldLosses", "/tickets/123/yield-losses"]
  ] as const)("%s requests %s", async (method, path) => {
    const { get, session } = createSession({ result: method });
    const { signal } = new AbortController();
    const client = new TicketsClient(session);

    const result = await client[method]("123", { signal });

    expect(get).toHaveBeenCalledWith(path, {}, { signal });
    expect(result).toEqual({ result: method });
  });

  it("getTicket works without call options", async () => {
    const { get, session } = createSession({ id: "9" });

    await new TicketsClient(session).getTicket("9");

    expect(get).toHaveBeenCalledWith("/tickets/9", {}, {});
  });

  it("getTicketCauses requests the list with the ticket cause cache TTL", async () => {
    const { get, session } = createSession(["Unknown"]);
    const { signal } = new AbortController();

    const result = await new TicketsClient(session).getTicketCauses({ signal });

    expect(get).toHaveBeenCalledWith(
      "/tickets/causes",
      {},
      { cacheTtlMs: CACHE_TTL_MS.ticketCauses, signal }
    );
    expect(result).toEqual(["Unknown"]);
  });
});
