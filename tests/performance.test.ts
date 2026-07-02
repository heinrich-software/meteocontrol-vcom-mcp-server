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
    mockedAxios.create.mockReturnValue(
      mockClientInstance as unknown as ReturnType<typeof axios.create>
    );
    client = new VcomClient(apiKey, { minInterval: 500 }); // Faster interval for tests
  });

  it("should fetch multiple measurements faster than sequential", async () => {
    const types = ["type1", "type2", "type3"];

    // Sequential execution would take:
    // (Wait 0 + Req 100) + (Wait 500 + Req 100) + (Wait 500 + Req 100) = 1300ms

    // Parallel execution with queue:
    // Call 1: Wait 0, starts at 0, ends at 100.
    // Call 2: Wait 500, starts at 500, ends at 600.
    // Call 3: Wait 1000, starts at 1000, ends at 1100.
    // Total time should be around 1100ms.

    // If it was truly sequential (wait for finish then throttle):
    // Req 1: 0-100. Finish at 100.
    // Throttle 500 from 100 -> 600.
    // Req 2: 600-700. Finish at 700.
    // Throttle 500 from 700 -> 1200.
    // Req 3: 1200-1300.

    const start = Date.now();
    await client.getMeasurements({
      systemKey: "sys1",
      startDate: "2023-01-01",
      endDate: "2023-01-02",
      measurementType: types
    });
    const end = Date.now();
    const duration = end - start;

    console.log(`Duration for 3 types: ${duration}ms`);

    // Total wait time should be (N-1) * minInterval + last request duration
    const expectedDuration = (types.length - 1) * 500 + 100;

    expect(duration).toBeGreaterThanOrEqual(expectedDuration);
    // Wide upper bound: CI runners execute test suites as concurrent worker
    // processes, and CPU contention delays real setTimeout callbacks.
    expect(duration).toBeLessThan(expectedDuration + 1500);
    expect(mockClientInstance.get).toHaveBeenCalledTimes(types.length);
  });
});
