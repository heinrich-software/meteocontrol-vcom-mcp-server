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
    mockClientInstance.get.mockClear();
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

  it("executes chunked measurement requests sequentially respecting minInterval", async () => {
    jest.useFakeTimers();
    const types = Array.from({ length: 11 }, (_, i) => `type${i + 1}`);
    const requestCount = 3;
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

  it("overlaps parallel independent calls while spacing dispatches by minInterval", async () => {
    jest.useFakeTimers();
    mockClientInstance.get.mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve({ data: [] }), 800))
    );

    let resolved = false;
    const pending = Promise.all([
      client.getLastDataInput("sys1"),
      client.getLastDataInput("sys2"),
      client.getLastDataInput("sys3")
    ]).then(() => {
      resolved = true;
    });

    const expectedParallelDuration = 2 * 500 + 800;
    await jest.advanceTimersByTimeAsync(expectedParallelDuration - 1);
    expect(resolved).toBe(false);

    await jest.advanceTimersByTimeAsync(1);
    await pending;
    expect(resolved).toBe(true);
    expect(mockClientInstance.get).toHaveBeenCalledTimes(3);
  });
});
