import { VcomClient } from "../src/api/vcomClient";
import { BASE_URL } from "../src/api/HttpSession";

function jsonResponse(data: unknown): Response {
  return new Response(JSON.stringify(data), {
    status: 200,
    headers: { "content-type": "application/json" }
  });
}

describe("Performance Benchmark", () => {
  let client: VcomClient;
  let fetchMock: jest.SpyInstance;
  let apiLatencyMs: number;
  const apiKey = "test-api-key";

  function apiCalls() {
    return fetchMock.mock.calls.filter(([url]) => String(url) !== `${BASE_URL}/login`);
  }

  beforeEach(() => {
    apiLatencyMs = 100;
    fetchMock = jest.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url === `${BASE_URL}/login`) {
        return Promise.resolve(jsonResponse({ access_token: "test-token", expires_in: 3600 }));
      }
      return new Promise((resolve) =>
        setTimeout(() => resolve(jsonResponse({ data: {} })), apiLatencyMs)
      );
    });
    client = new VcomClient(apiKey, {
      minInterval: 500,
      username: "offline-test-user",
      password: "offline-test-password"
    });
  });

  afterEach(() => {
    fetchMock.mockRestore();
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
    expect(apiCalls()).toHaveLength(requestCount);
  });

  it("overlaps parallel independent calls while spacing dispatches by minInterval", async () => {
    jest.useFakeTimers();
    apiLatencyMs = 800;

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
    expect(apiCalls()).toHaveLength(3);
  });
});
