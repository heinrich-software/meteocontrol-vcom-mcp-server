import { VcomClient } from "../src/api/vcomClient";
import axios from "axios";

jest.mock("axios");
const mockedAxios = axios as jest.Mocked<typeof axios>;

describe("Performance Benchmark", () => {
  let client: VcomClient;
  const apiKey = "test-api-key";

  const mockClientInstance = {
    get: jest.fn().mockImplementation(() => {
      // Simulate network delay
      return new Promise((resolve) => setTimeout(() => resolve({ data: { data: [] } }), 100));
    }),
    interceptors: {
      request: { use: jest.fn(), eject: jest.fn() },
      response: { use: jest.fn(), eject: jest.fn() }
    }
  };

  beforeEach(() => {
    mockedAxios.post.mockResolvedValue({ data: { access_token: "test-token", expires_in: 3600 } });
    mockedAxios.create.mockReturnValue(
      mockClientInstance as unknown as ReturnType<typeof axios.create>
    );
    client = new VcomClient(apiKey, {
      minInterval: 500,
      username: "offline-test-user",
      password: "offline-test-password"
    }); // Faster interval for tests
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("should fetch multiple measurements faster than sequential", async () => {
    jest.useFakeTimers();
    // 11 types are split into 3 requests of at most 5 abbreviations each
    const types = Array.from({ length: 11 }, (_, i) => `type${i + 1}`);
    const requestCount = 3;

    // Sequential execution would take 1300ms: 100 + (500 + 100) + (500 + 100).
    // Parallel execution with the throttle queue starts the requests at
    // 0, 500 and 1000ms; the last one ends at 1000 + 100 = 1100ms.
    const expectedDuration = (requestCount - 1) * 500 + 100;

    let resolved = false;
    const pending = client
      .getMeasurements({
        systemKey: "sys1",
        startDate: "2023-01-01",
        endDate: "2023-01-02",
        measurementType: types
      })
      .then(() => {
        resolved = true;
      });

    await jest.advanceTimersByTimeAsync(expectedDuration - 1);
    expect(resolved).toBe(false);

    await jest.advanceTimersByTimeAsync(1);
    await pending;
    expect(resolved).toBe(true);
    expect(mockClientInstance.get).toHaveBeenCalledTimes(requestCount);
  });
});
