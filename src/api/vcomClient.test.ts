import { VcomClient, VcomClientConfig } from "./vcomClient";
import axios, { AxiosError } from "axios";

jest.mock("axios");
const mockedAxios = axios as jest.Mocked<typeof axios>;

describe("VcomClient", () => {
  let client: VcomClient;
  const apiKey = "test-api-key";

  const mockClientInstance = {
    get: jest.fn(),
    post: jest.fn(),
    patch: jest.fn(),
    interceptors: {
      request: { use: jest.fn(), eject: jest.fn() },
      response: { use: jest.fn(), eject: jest.fn() }
    }
  };

  beforeEach(() => {
    mockedAxios.create.mockReturnValue(
      mockClientInstance as unknown as ReturnType<typeof axios.create>
    );
    mockedAxios.isAxiosError.mockImplementation((error): error is AxiosError => {
      return error && typeof error === "object" && "isAxiosError" in error;
    });
    client = new VcomClient(apiKey, { username: "test-user", password: "test-password" });
  });

  afterEach(() => {
    jest.clearAllMocks();
    mockClientInstance.post.mockReset();
    mockClientInstance.get.mockReset();
    mockClientInstance.patch.mockReset();
    // Default mock for login
    mockedAxios.post.mockResolvedValue({ data: { access_token: "test-token" } });
  });

  describe("Throttling", () => {
    beforeEach(() => {
      jest.useFakeTimers();
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it("should delay subsequent requests", async () => {
      mockClientInstance.get.mockResolvedValue({ data: {} });

      const both = Promise.all([client.getSystemObject("A"), client.getSystemObject("A")]);

      await jest.advanceTimersByTimeAsync(0);
      expect(mockClientInstance.get).toHaveBeenCalledTimes(1);

      // Default minInterval is 2000ms
      await jest.advanceTimersByTimeAsync(1999);
      expect(mockClientInstance.get).toHaveBeenCalledTimes(1);

      await jest.advanceTimersByTimeAsync(1);
      expect(mockClientInstance.get).toHaveBeenCalledTimes(2);
      await both;
    });
  });

  describe("Configuration", () => {
    it("VcomClient creates exactly one axios instance", () => {
      mockedAxios.create.mockClear();
      new VcomClient(apiKey, { username: "test-user", password: "test-password" });
      expect(mockedAxios.create).toHaveBeenCalledTimes(1);
    });

    it("should use default config when not provided", () => {
      const _defaultClient = new VcomClient(apiKey, {
        username: "test-user",
        password: "test-password"
      });
      expect(mockedAxios.create).toHaveBeenCalledWith(
        expect.objectContaining({
          timeout: 30000
        })
      );
    });

    it("should use custom config when provided", () => {
      const customConfig: VcomClientConfig = {
        timeout: 60000,
        maxRetries: 5,
        retryBaseDelay: 2000
      };
      new VcomClient(apiKey, { ...customConfig, username: "test-user", password: "test-password" });
      expect(mockedAxios.create).toHaveBeenCalledWith(
        expect.objectContaining({
          timeout: 60000
        })
      );
    });
  });

  describe("Retry Logic", () => {
    it("should retry on 429 status code", async () => {
      const error429 = {
        isAxiosError: true,
        response: { status: 429 }
      };

      mockClientInstance.get
        .mockRejectedValueOnce(error429)
        .mockResolvedValueOnce({ data: { success: true } });

      const clientWithRetry = new VcomClient(apiKey, {
        maxRetries: 3,
        retryBaseDelay: 10,
        minInterval: 0,
        username: "test-user",
        password: "test-password"
      });

      const result = await clientWithRetry.getSystems();

      expect(mockClientInstance.get).toHaveBeenCalledTimes(2);
      expect(result).toEqual({ success: true });
    });

    it("should retry on 500 status code", async () => {
      const error500 = {
        isAxiosError: true,
        response: { status: 500 }
      };

      mockClientInstance.get
        .mockRejectedValueOnce(error500)
        .mockResolvedValueOnce({ data: { success: true } });

      const clientWithRetry = new VcomClient(apiKey, {
        maxRetries: 3,
        retryBaseDelay: 10,
        minInterval: 0,
        username: "test-user",
        password: "test-password"
      });

      const result = await clientWithRetry.getSystems();

      expect(mockClientInstance.get).toHaveBeenCalledTimes(2);
      expect(result).toEqual({ success: true });
    });

    it("should not retry on 400 status code", async () => {
      const error400 = {
        isAxiosError: true,
        response: { status: 400 }
      };

      mockClientInstance.get.mockRejectedValue(error400);

      const clientWithRetry = new VcomClient(apiKey, {
        maxRetries: 3,
        minInterval: 0,
        username: "test-user",
        password: "test-password"
      });

      await expect(clientWithRetry.getSystems()).rejects.toEqual(error400);
      expect(mockClientInstance.get).toHaveBeenCalledTimes(1);
    });

    it("should stop retrying after max attempts", async () => {
      const error500 = {
        isAxiosError: true,
        response: { status: 500 }
      };

      mockClientInstance.get.mockRejectedValue(error500);

      const clientWithRetry = new VcomClient(apiKey, {
        maxRetries: 2,
        retryBaseDelay: 10,
        minInterval: 0,
        username: "test-user",
        password: "test-password"
      });

      await expect(clientWithRetry.getSystems()).rejects.toEqual(error500);
      expect(mockClientInstance.get).toHaveBeenCalledTimes(2);
    });

    it("should retry on network errors (no response)", async () => {
      const networkError = {
        isAxiosError: true,
        message: "Network Error"
      };

      mockClientInstance.get
        .mockRejectedValueOnce(networkError)
        .mockResolvedValueOnce({ data: { success: true } });

      const clientWithRetry = new VcomClient(apiKey, {
        maxRetries: 3,
        retryBaseDelay: 10,
        minInterval: 0,
        username: "test-user",
        password: "test-password"
      });

      const result = await clientWithRetry.getSystems();

      expect(mockClientInstance.get).toHaveBeenCalledTimes(2);
      expect(result).toEqual({ success: true });
    });
  });

  describe("Systems & Technical Data", () => {
    it("getSystems should fetch systems", async () => {
      const mockData = [{ key: "sys1" }];
      mockClientInstance.get.mockResolvedValue({ data: mockData });
      const result = await client.getSystems();
      expect(mockClientInstance.get).toHaveBeenCalledWith("/systems", { params: {} });
      expect(result).toEqual(mockData);
    });

    it("getTechnicalData should fetch data", async () => {
      const mockData = { serials: ["123"] };
      mockClientInstance.get.mockResolvedValue({ data: mockData });
      const result = await client.getTechnicalData("sys1");
      expect(mockClientInstance.get).toHaveBeenCalledWith("/systems/sys1/technical-data", {
        params: {}
      });
      expect(result).toEqual(mockData);
    });

    it("should encode special characters in systemKey", async () => {
      mockClientInstance.get.mockResolvedValue({ data: {} });
      await client.getTechnicalData("sys/1&2");
      expect(mockClientInstance.get).toHaveBeenCalledWith("/systems/sys%2F1%262/technical-data", {
        params: {}
      });
    });
  });

  describe("Measurements", () => {
    it("getMeasurements should fetch and transform data", async () => {
      const mockResponse = {
        data: [
          {
            systemKey: "sys1",
            "1_1_1": [{ timestamp: "2023-01-01T00:00:00", value: 10 }]
          }
        ]
      };
      mockClientInstance.get.mockResolvedValue({ data: mockResponse });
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
        data: [
          {
            systemKey: "sys1",
            "1_1_1": [{ timestamp: "2023-01-01T00:00:00", value: "42.5" }]
          }
        ]
      };
      mockClientInstance.get.mockResolvedValue({ data: mockResponse });
      const result = await client.getMeasurements({
        systemKey: "sys1",
        startDate: "2023-01-01",
        endDate: "2023-01-02",
        measurementType: ["1_1_1"]
      });
      expect(result.measurements[0].value).toBe(42.5);
      expect(typeof result.measurements[0].value).toBe("number");
    });

    it("getMeasurements returns only the requested system", async () => {
      const mockResponse = {
        data: [
          { systemKey: "A", E_Z_EVU: [{ timestamp: "t1", value: 1 }] },
          { systemKey: "B", E_Z_EVU: [{ timestamp: "t1", value: 2 }] }
        ]
      };
      mockClientInstance.get.mockResolvedValue({ data: mockResponse });
      const result = await client.getMeasurements({
        systemKey: "A",
        startDate: "2023-01-01",
        endDate: "2023-01-02",
        measurementType: ["E_Z_EVU"]
      });
      expect(result.measurements).toEqual([
        { timestamp: "t1", type: "E_Z_EVU", value: 1, systemKey: "A" }
      ]);
    });

    it("getMeasurements maps non-numeric values to null", async () => {
      const mockResponse = {
        data: [
          {
            systemKey: "A",
            E_Z_EVU: [
              { timestamp: "t1", value: "n/a" },
              { timestamp: "t2", value: "" },
              { timestamp: "t3", value: null },
              { timestamp: "t4", value: "12.5" }
            ]
          }
        ]
      };
      mockClientInstance.get.mockResolvedValue({ data: mockResponse });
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
      mockClientInstance.get.mockResolvedValue({ data: mockData });
      const result = await client.getBulkMeasurements({
        systemKey: "sys1",
        from: "2023",
        to: "2024"
      });
      expect(mockClientInstance.get).toHaveBeenCalledWith("/systems/sys1/bulk/measurements", {
        params: { from: "2023", to: "2024" }
      });
      expect(result).toEqual(mockData);
    });
  });

  describe("Tickets", () => {
    it("getTickets should fetch tickets", async () => {
      mockClientInstance.get.mockResolvedValue({ data: [] });
      await client.getTickets({});
      expect(mockClientInstance.get).toHaveBeenCalledWith("/tickets", {
        params: { systemKey: undefined, status: undefined, limit: undefined }
      });
    });

    it("createTicket should post data", async () => {
      mockClientInstance.post.mockResolvedValue({ data: { id: "tk1" } });
      await client.createTicket({ systemKey: "sys1", title: "Test", description: "Desc" });
      expect(mockClientInstance.post).toHaveBeenCalledWith("/tickets", expect.any(Object));
    });

    it("updateTicket should patch data", async () => {
      mockClientInstance.patch.mockResolvedValue({ data: { id: "tk1", status: "closed" } });
      await client.updateTicket({ ticketId: "tk1", status: "closed" });
      expect(mockClientInstance.patch).toHaveBeenCalledWith("/tickets/tk1", { status: "closed" });
    });
  });

  describe("Virtual Meters", () => {
    it("getVirtualMeters should fetch meters", async () => {
      mockClientInstance.get.mockResolvedValue({ data: [] });
      await client.getVirtualMeters("sys1");
      expect(mockClientInstance.get).toHaveBeenCalledWith("/systems/sys1/virtual-meters", {
        params: {}
      });
    });

    it("getVirtualMeterReadings should fetch readings", async () => {
      mockClientInstance.get.mockResolvedValue({ data: [] });
      await client.getVirtualMeterReadings({ systemKey: "sys1", deviceId: "dev1" });
      expect(mockClientInstance.get).toHaveBeenCalledWith(
        "/systems/sys1/virtual-meters/dev1/readings",
        {
          params: { from: undefined, to: undefined, type: undefined }
        }
      );
    });
  });

  describe("Analytics & Forecasts", () => {
    it("getSatelliteIrradiance should fetch data", async () => {
      mockClientInstance.get.mockResolvedValue({ data: {} });
      await client.getSatelliteIrradiance({ systemKey: "sys1", from: "2023", to: "2024" });
      expect(mockClientInstance.get).toHaveBeenCalledWith(
        "/systems/sys1/satellite/irradiance",
        expect.any(Object)
      );
    });

    it("getForecastForecast should fetch forecast", async () => {
      mockClientInstance.get.mockResolvedValue({ data: {} });
      await client.getForecastForecast({ systemKey: "sys1" });
      expect(mockClientInstance.get).toHaveBeenCalledWith(
        "/systems/sys1/forecasts/forecast",
        expect.any(Object)
      );
    });
  });
});
