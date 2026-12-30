import { VcomClient } from "./vcomClient";
import { BASE_URL, HttpError } from "./HttpSession";

function jsonResponse(data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json", ...headers }
  });
}

describe("VcomClient", () => {
  let client: VcomClient;
  let fetchMock: jest.SpyInstance;
  const apiKey = "test-api-key";

  function mockApi(
    handler: (url: string, init: RequestInit | undefined) => Promise<Response> | Response
  ) {
    fetchMock.mockImplementation((input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url === `${BASE_URL}/login`) {
        return Promise.resolve(jsonResponse({ access_token: "test-token", expires_in: 3600 }));
      }
      return Promise.resolve(handler(url, init));
    });
  }

  function apiCalls() {
    return fetchMock.mock.calls.filter(([url]) => String(url) !== `${BASE_URL}/login`);
  }

  beforeEach(() => {
    fetchMock = jest.spyOn(globalThis, "fetch");
    mockApi(() => jsonResponse({}));
    client = new VcomClient(apiKey, { username: "test-user", password: "test-password" });
  });

  afterEach(() => {
    fetchMock.mockRestore();
  });

  describe("Throttling", () => {
    beforeEach(() => {
      jest.useFakeTimers();
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it("should delay subsequent requests", async () => {
      mockApi(() => jsonResponse({}));

      const both = Promise.all([client.getLastDataInput("A"), client.getLastDataInput("A")]);

      await jest.advanceTimersByTimeAsync(0);
      await Promise.resolve();
      await Promise.resolve();
      expect(apiCalls()).toHaveLength(1);

      await jest.advanceTimersByTimeAsync(1999);
      expect(apiCalls()).toHaveLength(1);

      await jest.advanceTimersByTimeAsync(1);
      expect(apiCalls()).toHaveLength(2);
      await both;
    });
  });

  describe("Configuration", () => {
    it("shares one session and token across all domain methods", async () => {
      const sharedClient = new VcomClient(apiKey, {
        minInterval: 0,
        username: "test-user",
        password: "test-password"
      });
      await sharedClient.getSystems();
      await sharedClient.getTickets({});
      const loginCalls = fetchMock.mock.calls.filter(
        ([url]) => String(url) === `${BASE_URL}/login`
      );
      expect(loginCalls).toHaveLength(1);
    });
  });

  describe("Retry Logic", () => {
    it("should retry on 429 status code", async () => {
      let count = 0;
      mockApi(() => (++count === 1 ? jsonResponse({}, 429) : jsonResponse({ success: true })));

      const clientWithRetry = new VcomClient(apiKey, {
        maxRetries: 3,
        retryBaseDelay: 10,
        minInterval: 0,
        username: "test-user",
        password: "test-password"
      });

      const result = await clientWithRetry.getSystems();
      expect(apiCalls()).toHaveLength(2);
      expect(result).toEqual({ success: true });
    });

    it("should retry on 500 status code", async () => {
      let count = 0;
      mockApi(() => (++count === 1 ? jsonResponse({}, 500) : jsonResponse({ success: true })));

      const clientWithRetry = new VcomClient(apiKey, {
        maxRetries: 3,
        retryBaseDelay: 10,
        minInterval: 0,
        username: "test-user",
        password: "test-password"
      });

      const result = await clientWithRetry.getSystems();
      expect(apiCalls()).toHaveLength(2);
      expect(result).toEqual({ success: true });
    });

    it("should not retry on 400 status code", async () => {
      mockApi(() => jsonResponse({}, 400));

      const clientWithRetry = new VcomClient(apiKey, {
        maxRetries: 3,
        minInterval: 0,
        username: "test-user",
        password: "test-password"
      });

      await expect(clientWithRetry.getSystems()).rejects.toThrow(HttpError);
      expect(apiCalls()).toHaveLength(1);
    });

    it("should stop retrying after max attempts", async () => {
      mockApi(() => jsonResponse({}, 500));

      const clientWithRetry = new VcomClient(apiKey, {
        maxRetries: 2,
        retryBaseDelay: 10,
        minInterval: 0,
        username: "test-user",
        password: "test-password"
      });

      await expect(clientWithRetry.getSystems()).rejects.toThrow(HttpError);
      expect(apiCalls()).toHaveLength(2);
    });

    it("should retry on network errors (no response)", async () => {
      let count = 0;
      mockApi(() => {
        if (++count === 1) return Promise.reject(new TypeError("fetch failed"));
        return jsonResponse({ success: true });
      });

      const clientWithRetry = new VcomClient(apiKey, {
        maxRetries: 3,
        retryBaseDelay: 10,
        minInterval: 0,
        username: "test-user",
        password: "test-password"
      });

      const result = await clientWithRetry.getSystems();
      expect(apiCalls()).toHaveLength(2);
      expect(result).toEqual({ success: true });
    });
  });

  describe("Systems & Technical Data", () => {
    it("getSystems should fetch systems", async () => {
      const mockData = [{ key: "sys1" }];
      mockApi(() => jsonResponse(mockData));
      const result = await client.getSystems();
      expect(apiCalls()[0][0]).toBe(`${BASE_URL}/systems`);
      expect(result).toEqual(mockData);
    });

    it("getTechnicalData should fetch data", async () => {
      const mockData = { serials: ["123"] };
      mockApi(() => jsonResponse(mockData));
      const result = await client.getTechnicalData("sys1");
      expect(apiCalls()[0][0]).toBe(`${BASE_URL}/systems/sys1/technical-data`);
      expect(result).toEqual(mockData);
    });

    it("should encode special characters in systemKey", async () => {
      mockApi(() => jsonResponse({}));
      await client.getTechnicalData("sys/1&2");
      expect(apiCalls()[0][0]).toBe(`${BASE_URL}/systems/sys%2F1%262/technical-data`);
    });
  });

  describe("Measurements", () => {
    it("getMeasurements should fetch and transform data", async () => {
      const mockResponse = {
        data: { "1_1_1": [{ timestamp: "2023-01-01T00:00:00", value: 10 }] }
      };
      mockApi(() => jsonResponse(mockResponse));
      const result = await client.getMeasurements({
        systemKey: "sys1",
        startDate: "2023-01-01",
        endDate: "2023-01-02",
        measurementType: ["1_1_1"]
      });
      expect(result.measurements[0].type).toBe("1_1_1");
      expect(result.measurements[0].value).toBe(10);
    });

    it("getMeasurements should convert string values to numbers", async () => {
      const mockResponse = {
        data: { "1_1_1": [{ timestamp: "2023-01-01T00:00:00", value: "42.5" }] }
      };
      mockApi(() => jsonResponse(mockResponse));
      const result = await client.getMeasurements({
        systemKey: "sys1",
        startDate: "2023-01-01",
        endDate: "2023-01-02",
        measurementType: ["1_1_1"]
      });
      expect(result.measurements[0].value).toBe(42.5);
      expect(typeof result.measurements[0].value).toBe("number");
    });

    it("getMeasurements maps non-numeric values to null", async () => {
      const mockResponse = {
        data: {
          E_Z_EVU: [
            { timestamp: "t1", value: "n/a" },
            { timestamp: "t2", value: "" },
            { timestamp: "t3", value: null },
            { timestamp: "t4", value: "12.5" }
          ]
        }
      };
      mockApi(() => jsonResponse(mockResponse));
      const result = await client.getMeasurements({
        systemKey: "A",
        startDate: "2023-01-01",
        endDate: "2023-01-02",
        measurementType: ["E_Z_EVU"]
      });
      expect(result.measurements.map((m) => m.value)).toEqual([null, null, null, 12.5]);
    });

    it("getBulkMeasurements should fetch raw bulk data", async () => {
      const mockData = { values: [] };
      mockApi(() => jsonResponse(mockData));
      const result = await client.getBulkMeasurements({
        systemKey: "sys1",
        from: "2023",
        to: "2024"
      });
      expect(apiCalls()[0][0]).toBe(`${BASE_URL}/systems/sys1/bulk/measurements?from=2023&to=2024`);
      expect(result).toEqual(mockData);
    });
  });

  describe("Tickets", () => {
    it("getTickets should fetch tickets", async () => {
      mockApi(() => jsonResponse([]));
      await client.getTickets({});
      expect(apiCalls()[0][0]).toBe(`${BASE_URL}/tickets`);
    });

    it("createTicket should post data", async () => {
      mockApi(() => jsonResponse({ id: "tk1" }));
      await client.createTicket({
        systemKey: "sys1",
        designation: "Test",
        createdAt: "2026-01-01T00:00:00.000Z"
      });
      const [url, init] = apiCalls()[0];
      expect(url).toBe(`${BASE_URL}/tickets`);
      expect(init.method).toBe("POST");
      expect(JSON.parse(String(init.body))).toMatchObject({
        systemKey: "sys1",
        designation: "Test"
      });
    });

    it("updateTicket should patch data", async () => {
      mockApi(() => jsonResponse({ id: "tk1", status: "closed" }));
      await client.updateTicket({ ticketId: "tk1", status: "closed" });
      const [url, init] = apiCalls()[0];
      expect(url).toBe(`${BASE_URL}/tickets/tk1`);
      expect(init.method).toBe("PATCH");
      expect(JSON.parse(String(init.body))).toEqual({ status: "closed" });
    });
  });

  describe("Virtual Meters", () => {
    it("getVirtualMeters should fetch meters", async () => {
      mockApi(() => jsonResponse([]));
      await client.getVirtualMeters("sys1");
      expect(apiCalls()[0][0]).toBe(`${BASE_URL}/systems/sys1/virtual-meters`);
    });

    it("getVirtualMeterReadings should fetch readings", async () => {
      mockApi(() => jsonResponse([]));
      await client.getVirtualMeterReadings({ systemKey: "sys1", deviceId: "dev1" });
      expect(apiCalls()[0][0]).toBe(`${BASE_URL}/systems/sys1/virtual-meters/dev1/readings`);
    });
  });

  describe("Analytics & Forecasts", () => {
    it("getSatelliteIrradiance should fetch data", async () => {
      mockApi(() => jsonResponse({}));
      await client.getSatelliteIrradiance({ systemKey: "sys1", from: "2023", to: "2024" });
      expect(apiCalls()[0][0]).toBe(
        `${BASE_URL}/systems/sys1/satellite/irradiance?from=2023&to=2024`
      );
    });

    it("getForecast should fetch forecast", async () => {
      mockApi(() => jsonResponse({}));
      await client.getForecast({ systemKey: "sys1" });
      expect(apiCalls()[0][0]).toBe(`${BASE_URL}/systems/sys1/forecasts/forecast?format=json`);
    });
  });
});
