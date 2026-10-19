import axios, { AxiosError } from "axios";
import { HttpSession, isResponseTooLarge } from "./HttpSession";
import { VcomClientConfig } from "./types";

jest.mock("axios");
const mockedAxios = axios as jest.Mocked<typeof axios>;

type Handler = (arg: unknown) => unknown;

describe("HttpSession", () => {
  let instance: jest.Mock & {
    get: jest.Mock;
    post: jest.Mock;
    patch: jest.Mock;
    interceptors: {
      request: { use: jest.Mock };
      response: { use: jest.Mock };
    };
  };

  const baseConfig: VcomClientConfig = {
    username: "test-user",
    password: "test-password",
    minInterval: 0,
    retryBaseDelay: 1
  };

  const createSession = (config: VcomClientConfig = {}): HttpSession =>
    new HttpSession("test-api-key", { ...baseConfig, ...config });

  const responseErrorHandler = (): Handler => instance.interceptors.response.use.mock.calls[0][1];
  const requestHandler = (): Handler => instance.interceptors.request.use.mock.calls[0][0];

  beforeEach(() => {
    jest.resetAllMocks();
    instance = Object.assign(jest.fn(), {
      get: jest.fn(),
      post: jest.fn(),
      patch: jest.fn(),
      interceptors: {
        request: { use: jest.fn() },
        response: { use: jest.fn() }
      }
    });
    mockedAxios.create.mockReturnValue(instance as unknown as ReturnType<typeof axios.create>);
    mockedAxios.isAxiosError.mockImplementation(
      (error): error is AxiosError =>
        !!error && typeof error === "object" && "isAxiosError" in error
    );
    mockedAxios.post.mockResolvedValue({ data: { access_token: "token-1" } });
  });

  describe("retry policy", () => {
    it("post is not retried on 502", async () => {
      const error = { isAxiosError: true, response: { status: 502 } };
      instance.post.mockRejectedValue(error);

      await expect(createSession().post("/tickets", { a: 1 })).rejects.toEqual(error);
      expect(instance.post).toHaveBeenCalledTimes(1);
    });

    it("post is not retried on network error", async () => {
      const error = { isAxiosError: true };
      instance.post.mockRejectedValue(error);

      await expect(createSession().post("/tickets", {})).rejects.toEqual(error);
      expect(instance.post).toHaveBeenCalledTimes(1);
    });

    it("post is retried on 429", async () => {
      instance.post
        .mockRejectedValueOnce({ isAxiosError: true, response: { status: 429 } })
        .mockResolvedValueOnce({ data: { id: "T1" } });

      const result = await createSession().post("/tickets", {});

      expect(instance.post).toHaveBeenCalledTimes(2);
      expect(result.data).toEqual({ id: "T1" });
    });

    it("get is retried on 503 up to maxRetries", async () => {
      const error = { isAxiosError: true, response: { status: 503 } };
      instance.get.mockRejectedValue(error);

      await expect(createSession({ maxRetries: 3 }).get("/systems")).rejects.toEqual(error);
      expect(instance.get).toHaveBeenCalledTimes(3);
    });

    it("get is not retried when the response exceeds the size limit", async () => {
      const error = {
        isAxiosError: true,
        code: "ERR_BAD_RESPONSE",
        message: "maxContentLength size of 20000000 exceeded",
        request: {}
      };
      instance.get.mockRejectedValue(error);

      await expect(createSession().get("/systems")).rejects.toEqual(error);
      expect(instance.get).toHaveBeenCalledTimes(1);
    });

    it("patch follows the get retry rules", async () => {
      instance.patch
        .mockRejectedValueOnce({ isAxiosError: true, response: { status: 503 } })
        .mockResolvedValueOnce({ data: { ok: true } });

      const result = await createSession().patch("/tickets/1", {});

      expect(instance.patch).toHaveBeenCalledTimes(2);
      expect(result.data).toEqual({ ok: true });
    });
  });

  describe("authentication", () => {
    const unauthorized = (token?: string): unknown => ({
      isAxiosError: true,
      response: { status: 401 },
      config: {
        url: "/systems",
        headers: token ? { Authorization: `Bearer ${token}` } : {}
      }
    });

    it("login is single-flight under concurrent 401s", async () => {
      instance.mockResolvedValue({ data: "replayed" });
      createSession();

      const handler = responseErrorHandler();
      const results = await Promise.all(
        Array.from({ length: 5 }, () => handler(unauthorized("old-token")))
      );

      expect(mockedAxios.post).toHaveBeenCalledTimes(1);
      expect(instance).toHaveBeenCalledTimes(5);
      expect(results).toHaveLength(5);
    });

    it("login is single-flight between request interceptor and 401 handler", async () => {
      instance.mockResolvedValue({ data: "replayed" });
      createSession();

      await Promise.all([
        requestHandler()({ url: "/systems", headers: {} }),
        responseErrorHandler()(unauthorized())
      ]);

      expect(mockedAxios.post).toHaveBeenCalledTimes(1);
    });

    it("401 does not trigger a second login when the token was already refreshed", async () => {
      instance.mockResolvedValue({ data: "replayed" });
      createSession();

      await requestHandler()({ url: "/systems", headers: {} });
      expect(mockedAxios.post).toHaveBeenCalledTimes(1);

      await responseErrorHandler()(unauthorized("stale-token"));

      expect(mockedAxios.post).toHaveBeenCalledTimes(1);
      const replayed = instance.mock.calls[0][0] as { headers: { Authorization: string } };
      expect(replayed.headers.Authorization).toBe("Bearer token-1");
    });

    it("401 with the current token clears it and logs in again", async () => {
      instance.mockResolvedValue({ data: "replayed" });
      mockedAxios.post
        .mockResolvedValueOnce({ data: { access_token: "token-1" } })
        .mockResolvedValueOnce({ data: { access_token: "token-2" } });
      createSession();

      await requestHandler()({ url: "/systems", headers: {} });
      await responseErrorHandler()(unauthorized("token-1"));

      expect(mockedAxios.post).toHaveBeenCalledTimes(2);
      const replayed = instance.mock.calls[0][0] as { headers: { Authorization: string } };
      expect(replayed.headers.Authorization).toBe("Bearer token-2");
    });

    it("replay is not repeated when the request was already retried", async () => {
      createSession();
      const error = unauthorized("old-token") as { config: Record<string, unknown> };
      error.config._retry = true;

      await expect(responseErrorHandler()(error)).rejects.toBe(error);
      expect(instance).not.toHaveBeenCalled();
      expect(mockedAxios.post).not.toHaveBeenCalled();
    });

    it("failed login rejects all waiters and leaves no stale promise", async () => {
      instance.mockResolvedValue({ data: "replayed" });
      mockedAxios.post
        .mockRejectedValueOnce(new Error("boom"))
        .mockResolvedValueOnce({ data: { access_token: "token-2" } });
      createSession();
      const handler = responseErrorHandler();

      const settled = await Promise.allSettled([
        handler(unauthorized("a")),
        handler(unauthorized("b")),
        handler(unauthorized("c"))
      ]);

      expect(settled.every((s) => s.status === "rejected")).toBe(true);
      expect(mockedAxios.post).toHaveBeenCalledTimes(1);

      await expect(handler(unauthorized("d"))).resolves.toEqual({ data: "replayed" });
      expect(mockedAxios.post).toHaveBeenCalledTimes(2);
    });

    it("login uses configured timeout", async () => {
      createSession();
      await requestHandler()({ url: "/systems", headers: {} });

      expect(mockedAxios.post).toHaveBeenCalledWith(
        expect.stringContaining("/login"),
        expect.any(URLSearchParams),
        expect.objectContaining({
          timeout: 30000,
          headers: expect.objectContaining({
            "X-API-KEY": "test-api-key",
            "Content-Type": "application/x-www-form-urlencoded"
          })
        })
      );
    });

    it.each([
      [{ data: {} }],
      [{ data: { access_token: "" } }],
      [{ data: { access_token: 5 } }],
      [{}]
    ])("login without a valid token fails and sets no token (%j)", async (response) => {
      mockedAxios.post.mockResolvedValue(response);
      createSession();

      await expect(requestHandler()({ url: "/systems", headers: {} })).rejects.toThrow(
        "Login succeeded but no access token was returned by the MeteoControl API."
      );

      mockedAxios.post.mockResolvedValue({ data: { access_token: "token-2" } });
      const config = (await requestHandler()({ url: "/systems", headers: {} })) as {
        headers: { Authorization: string };
      };
      expect(mockedAxios.post).toHaveBeenCalledTimes(2);
      expect(config.headers.Authorization).toBe("Bearer token-2");
    });

    it("maps a 401 on login to a credentials error", async () => {
      mockedAxios.post.mockRejectedValue({ isAxiosError: true, response: { status: 401 } });
      createSession();

      await expect(requestHandler()({ url: "/systems", headers: {} })).rejects.toThrow(
        "Invalid MeteoControl username or password."
      );
    });
  });

  describe("axios instance", () => {
    it("axios instance has response size limit", () => {
      createSession();

      expect(mockedAxios.create).toHaveBeenCalledWith(
        expect.objectContaining({ maxContentLength: 20000000, maxBodyLength: 20000000 })
      );
    });

    it("maxResponseBytes is configurable", () => {
      createSession({ maxResponseBytes: 1234 });

      expect(mockedAxios.create).toHaveBeenCalledWith(
        expect.objectContaining({ maxContentLength: 1234, maxBodyLength: 1234 })
      );
    });
  });

  describe("throttle", () => {
    beforeEach(() => {
      jest.useFakeTimers();
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it("enforces minInterval across all callers of one session", async () => {
      instance.get.mockResolvedValue({ data: {} });
      const session = createSession({ minInterval: 100 });

      const all = Promise.all([session.get("/a"), session.get("/b"), session.get("/c")]);

      await jest.advanceTimersByTimeAsync(0);
      expect(instance.get).toHaveBeenCalledTimes(1);

      await jest.advanceTimersByTimeAsync(99);
      expect(instance.get).toHaveBeenCalledTimes(1);

      await jest.advanceTimersByTimeAsync(1);
      expect(instance.get).toHaveBeenCalledTimes(2);

      await jest.advanceTimersByTimeAsync(99);
      expect(instance.get).toHaveBeenCalledTimes(2);

      await jest.advanceTimersByTimeAsync(1);
      expect(instance.get).toHaveBeenCalledTimes(3);
      await all;
    });
  });
});

describe("isResponseTooLarge", () => {
  it("detects ERR_BAD_RESPONSE without a response", () => {
    expect(isResponseTooLarge({ code: "ERR_BAD_RESPONSE", request: {} })).toBe(true);
  });

  it("detects a maxContentLength message", () => {
    expect(isResponseTooLarge({ message: "maxContentLength size of 5 exceeded" })).toBe(true);
  });

  it("ignores ERR_BAD_RESPONSE with a response and unrelated errors", () => {
    expect(isResponseTooLarge({ code: "ERR_BAD_RESPONSE", response: { status: 502 } })).toBe(false);
    expect(isResponseTooLarge({ code: "ECONNABORTED", request: {} })).toBe(false);
    expect(isResponseTooLarge(null)).toBe(false);
    expect(isResponseTooLarge("maxContentLength")).toBe(false);
  });
});
