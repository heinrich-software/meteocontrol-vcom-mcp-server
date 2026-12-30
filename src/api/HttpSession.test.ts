import axios, { AxiosError } from "axios";
import { HttpSession, QuotaExhaustedError, isResponseTooLarge } from "./HttpSession";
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

    it("patch retries on 429 but not on 503 or network errors", async () => {
      instance.patch
        .mockRejectedValueOnce({ isAxiosError: true, response: { status: 429 } })
        .mockResolvedValueOnce({ data: { ok: true } });

      const result = await createSession({ maxRetries: 3 }).patch("/tickets/1", {});

      expect(instance.patch).toHaveBeenCalledTimes(2);
      expect(result.data).toEqual({ ok: true });

      const serverError = { isAxiosError: true, response: { status: 503 } };
      instance.patch.mockRejectedValue(serverError);
      await expect(createSession({ maxRetries: 3 }).patch("/tickets/1", {})).rejects.toEqual(
        serverError
      );
      expect(instance.patch).toHaveBeenCalledTimes(3);

      const networkError = { isAxiosError: true, message: "ECONNRESET" };
      instance.patch.mockRejectedValue(networkError);
      await expect(createSession({ maxRetries: 3 }).patch("/tickets/1", {})).rejects.toEqual(
        networkError
      );
      expect(instance.patch).toHaveBeenCalledTimes(4);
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

  describe("OAuth login", () => {
    const OAUTH_SECRET = "AYB=~9_f-BvNoLt8+x=3maCq)>/?@Nom";
    const loginBody = (call: number): string =>
      (mockedAxios.post.mock.calls[call][1] as URLSearchParams).toString();
    const loginParams = (call: number): Record<string, string> =>
      Object.fromEntries(new URLSearchParams(loginBody(call)));
    const authenticate = async (): Promise<unknown> =>
      requestHandler()({ url: "/systems", headers: {} });
    const loginResponse = (
      accessToken: string,
      expiresIn: number | undefined,
      refreshToken?: string
    ): { data: Record<string, unknown> } => ({
      data: { access_token: accessToken, expires_in: expiresIn, refresh_token: refreshToken }
    });

    beforeEach(() => {
      jest.useFakeTimers();
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it("password grant sends client_id and client_secret", async () => {
      createSession();
      await authenticate();

      expect(loginParams(0)).toEqual({
        grant_type: "password",
        username: "test-user",
        password: "test-password",
        client_id: "vcom-api",
        client_secret: OAUTH_SECRET
      });
      expect(loginBody(0)).toContain("grant_type=password");
      expect(loginBody(0)).toContain("client_id=vcom-api");
    });

    it("clientId and clientSecret can be overridden", async () => {
      createSession({ clientId: "x", clientSecret: "y" });
      await authenticate();

      expect(loginBody(0)).toContain("client_id=x&client_secret=y");
    });

    it("expired token is refreshed with refresh_token grant", async () => {
      mockedAxios.post
        .mockResolvedValueOnce(loginResponse("token-1", 120, "refresh-1"))
        .mockResolvedValueOnce(loginResponse("token-2", 120, "refresh-2"));
      createSession();
      await authenticate();

      await jest.advanceTimersByTimeAsync(59_000);
      await authenticate();
      expect(mockedAxios.post).toHaveBeenCalledTimes(1);

      await jest.advanceTimersByTimeAsync(2_000);
      const config = (await authenticate()) as { headers: { Authorization: string } };

      expect(mockedAxios.post).toHaveBeenCalledTimes(2);
      expect(loginParams(1)).toEqual({
        grant_type: "refresh_token",
        refresh_token: "refresh-1",
        client_id: "vcom-api",
        client_secret: OAUTH_SECRET
      });
      expect(config.headers.Authorization).toBe("Bearer token-2");
    });

    it("the new refresh token replaces the old one", async () => {
      mockedAxios.post
        .mockResolvedValueOnce(loginResponse("token-1", 120, "refresh-1"))
        .mockResolvedValueOnce(loginResponse("token-2", 120, "refresh-2"))
        .mockResolvedValueOnce(loginResponse("token-3", 120, "refresh-3"));
      createSession();
      await authenticate();
      await jest.advanceTimersByTimeAsync(61_000);
      await authenticate();
      await jest.advanceTimersByTimeAsync(61_000);
      await authenticate();

      expect(loginParams(2).refresh_token).toBe("refresh-2");
    });

    it("refresh failure falls back to password grant", async () => {
      mockedAxios.post
        .mockResolvedValueOnce(loginResponse("token-1", 120, "refresh-1"))
        .mockRejectedValueOnce({ isAxiosError: true, response: { status: 400 } })
        .mockResolvedValueOnce(loginResponse("token-2", 120, "refresh-2"));
      createSession();
      await authenticate();
      await jest.advanceTimersByTimeAsync(61_000);

      const config = (await authenticate()) as { headers: { Authorization: string } };

      expect(mockedAxios.post).toHaveBeenCalledTimes(3);
      expect(loginParams(1).grant_type).toBe("refresh_token");
      expect(loginParams(2).grant_type).toBe("password");
      expect(config.headers.Authorization).toBe("Bearer token-2");
    });

    it("a failed refresh clears the refresh token", async () => {
      mockedAxios.post
        .mockResolvedValueOnce(loginResponse("token-1", 120, "refresh-1"))
        .mockRejectedValueOnce({ isAxiosError: true, response: { status: 401 } })
        .mockResolvedValueOnce(loginResponse("token-2", 120))
        .mockResolvedValueOnce(loginResponse("token-3", 120));
      createSession();
      await authenticate();
      await jest.advanceTimersByTimeAsync(61_000);
      await authenticate();
      await jest.advanceTimersByTimeAsync(61_000);
      await authenticate();

      expect(loginParams(3).grant_type).toBe("password");
    });

    it("refresh failing with a server error keeps the refresh token and surfaces the error", async () => {
      const serverError = { isAxiosError: true, response: { status: 503 } };
      mockedAxios.post
        .mockResolvedValueOnce(loginResponse("token-1", 120, "refresh-1"))
        .mockRejectedValueOnce(serverError)
        .mockResolvedValueOnce(loginResponse("token-2", 120, "refresh-2"));
      createSession();
      await authenticate();
      await jest.advanceTimersByTimeAsync(61_000);

      await expect(authenticate()).rejects.toMatchObject({
        name: "OAuthRequestError",
        message: "MeteoControl OAuth request failed.",
        status: 503
      });
      await authenticate();

      expect(loginParams(2)).toEqual(
        expect.objectContaining({ grant_type: "refresh_token", refresh_token: "refresh-1" })
      );
    });

    it("parallel requests during expiry trigger one refresh", async () => {
      mockedAxios.post
        .mockResolvedValueOnce(loginResponse("token-1", 120, "refresh-1"))
        .mockResolvedValueOnce(loginResponse("token-2", 120, "refresh-2"));
      createSession();
      await authenticate();
      await jest.advanceTimersByTimeAsync(61_000);

      await Promise.all(Array.from({ length: 5 }, () => authenticate()));

      expect(mockedAxios.post).toHaveBeenCalledTimes(2);
      expect(loginParams(1).grant_type).toBe("refresh_token");
    });

    it.each([[undefined], [0], [-5], [Number.NaN]])(
      "token without a positive expires_in (%s) never expires on its own",
      async (expiresIn) => {
        mockedAxios.post.mockResolvedValue(loginResponse("token-1", expiresIn, "refresh-1"));
        createSession();
        await authenticate();

        await jest.advanceTimersByTimeAsync(10 * 24 * 3600 * 1000);
        await authenticate();

        expect(mockedAxios.post).toHaveBeenCalledTimes(1);
      }
    );

    it("failed login is not retried within 60 seconds", async () => {
      mockedAxios.post.mockRejectedValue({ isAxiosError: true, response: { status: 401 } });
      createSession();
      const invalid = "Invalid MeteoControl username or password.";

      await expect(authenticate()).rejects.toThrow(invalid);
      expect(mockedAxios.post).toHaveBeenCalledTimes(1);

      await jest.advanceTimersByTimeAsync(59_000);
      await expect(authenticate()).rejects.toThrow(invalid);
      expect(mockedAxios.post).toHaveBeenCalledTimes(1);

      await jest.advanceTimersByTimeAsync(1_000);
      await expect(authenticate()).rejects.toThrow(invalid);
      expect(mockedAxios.post).toHaveBeenCalledTimes(2);
    });

    it("maps a 400 invalid_grant on the password grant to a credentials error with cooldown", async () => {
      mockedAxios.post.mockRejectedValue({
        isAxiosError: true,
        response: { status: 400, data: { error: "invalid_grant" } }
      });
      createSession();
      const invalid = "Invalid MeteoControl username or password.";

      await expect(authenticate()).rejects.toThrow(invalid);
      expect(mockedAxios.post).toHaveBeenCalledTimes(1);

      await jest.advanceTimersByTimeAsync(59_000);
      await expect(authenticate()).rejects.toThrow(invalid);
      expect(mockedAxios.post).toHaveBeenCalledTimes(1);

      await jest.advanceTimersByTimeAsync(1_000);
      await expect(authenticate()).rejects.toThrow(invalid);
      expect(mockedAxios.post).toHaveBeenCalledTimes(2);
    });

    it("an API 401 with a refresh token uses the refresh grant and replays the request", async () => {
      mockedAxios.post
        .mockResolvedValueOnce(loginResponse("token-1", 3600, "refresh-1"))
        .mockResolvedValueOnce(loginResponse("token-2", 3600, "refresh-2"));
      instance.mockResolvedValue({ data: "replayed" });
      createSession();
      await authenticate();

      const result = await responseErrorHandler()({
        isAxiosError: true,
        response: { status: 401 },
        config: { url: "/systems", headers: { Authorization: "Bearer token-1" } }
      });

      expect(mockedAxios.post).toHaveBeenCalledTimes(2);
      expect(loginParams(1)).toMatchObject({
        grant_type: "refresh_token",
        refresh_token: "refresh-1"
      });
      const replayed = instance.mock.calls[0][0] as { headers: { Authorization: string } };
      expect(replayed.headers.Authorization).toBe("Bearer token-2");
      expect(result).toEqual({ data: "replayed" });
    });

    it.each([
      ["network error", { isAxiosError: true }, undefined],
      ["server error", { isAxiosError: true, response: { status: 503 } }, 503]
    ])("%s on login does not start the cooldown", async (_name, error, expectedStatus) => {
      mockedAxios.post.mockRejectedValueOnce(error);
      createSession();

      await expect(authenticate()).rejects.toMatchObject({
        name: "OAuthRequestError",
        message: "MeteoControl OAuth request failed.",
        status: expectedStatus
      });
      await authenticate();

      expect(mockedAxios.post).toHaveBeenCalledTimes(2);
    });

    it("strips raw Axios config and credentials from OAuth error causes", async () => {
      const rawAxiosError = Object.assign(new Error("Request failed with status code 401"), {
        isAxiosError: true,
        code: "ERR_BAD_REQUEST",
        response: { status: 401 },
        config: {
          headers: { "X-API-KEY": "super-secret-key" },
          data: new URLSearchParams({ password: "super-secret-password" })
        }
      });
      mockedAxios.post.mockRejectedValueOnce(rawAxiosError);
      createSession();

      let caught: unknown;
      try {
        await authenticate();
      } catch (err) {
        caught = err;
      }

      const outer = caught as Error & { cause?: Error & { cause?: unknown; status?: number } };
      expect(outer.message).toBe("Invalid MeteoControl username or password.");
      expect(outer.cause?.name).toBe("OAuthRequestError");
      expect(outer.cause?.status).toBe(401);
      const inner = outer.cause?.cause as Record<string, unknown>;
      expect(inner).toBeInstanceOf(Error);
      expect(inner).not.toHaveProperty("config");
      expect(JSON.stringify(outer.cause)).not.toContain("super-secret");
      expect(JSON.stringify(inner)).not.toContain("super-secret");
    });

    it("a successful login ends the cooldown", async () => {
      mockedAxios.post
        .mockRejectedValueOnce({ isAxiosError: true, response: { status: 401 } })
        .mockResolvedValue(loginResponse("token-1", 120, "refresh-1"));
      createSession();

      await expect(authenticate()).rejects.toThrow("Invalid MeteoControl");
      await jest.advanceTimersByTimeAsync(60_000);
      await authenticate();

      expect(mockedAxios.post).toHaveBeenCalledTimes(2);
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

    it("default minInterval is 2000", async () => {
      instance.get.mockResolvedValue({ data: {} });
      const session = new HttpSession("test-api-key", { username: "u", password: "p" });

      const both = Promise.all([session.get("/a"), session.get("/b")]);

      await jest.advanceTimersByTimeAsync(1999);
      expect(instance.get).toHaveBeenCalledTimes(1);

      await jest.advanceTimersByTimeAsync(1);
      expect(instance.get).toHaveBeenCalledTimes(2);
      await both;
    });
  });

  describe("cancellation", () => {
    it("does not start a cached load for a pre-aborted caller", async () => {
      const session = createSession();
      const controller = new AbortController();
      controller.abort();
      await expect(
        session.get("/systems", {}, { cacheTtlMs: 1000, signal: controller.signal })
      ).rejects.toMatchObject({ name: "AbortError" });
      expect(instance.get).not.toHaveBeenCalled();
    });
    const NOW = new Date("2016-02-25T10:31:57.000Z");

    beforeEach(() => {
      jest.useFakeTimers();
      jest.setSystemTime(NOW);
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it("abort during throttle wait sends no request", async () => {
      instance.get.mockResolvedValue({ data: {} });
      const session = createSession({ minInterval: 100 });
      const first = session.get("/a");
      await jest.advanceTimersByTimeAsync(0);
      await first;

      const controller = new AbortController();
      const second = session.get("/b", {}, { signal: controller.signal });
      const assertion = expect(second).rejects.toMatchObject({ name: "AbortError" });
      await jest.advanceTimersByTimeAsync(50);
      controller.abort();
      await assertion;

      await jest.advanceTimersByTimeAsync(500);
      expect(instance.get).toHaveBeenCalledTimes(1);
      expect(jest.getTimerCount()).toBe(0);
    });

    it("an already aborted signal sends no request", async () => {
      const session = createSession();
      const controller = new AbortController();
      controller.abort();

      await expect(session.get("/a", {}, { signal: controller.signal })).rejects.toMatchObject({
        name: "AbortError",
        message: "Request cancelled."
      });
      await expect(
        session.post("/tickets", {}, { signal: controller.signal })
      ).rejects.toMatchObject({ name: "AbortError" });
      expect(instance.get).not.toHaveBeenCalled();
      expect(instance.post).not.toHaveBeenCalled();
    });

    it.each(["post", "patch"] as const)(
      "does not start a %s write when cancellation occurs just before send",
      async (method) => {
        const session = createSession({ minInterval: 0 });
        const controller = new AbortController();
        const request = session[method]("/tickets", { x: 1 }, { signal: controller.signal });
        controller.abort();

        await expect(request).rejects.toMatchObject({ name: "AbortError" });
        expect(instance[method]).not.toHaveBeenCalled();
      }
    );

    it.each(["post", "patch"] as const)(
      "does not cancel a %s write after it has been sent",
      async (method) => {
        let resolveWrite: (value: { data: { ok: true } }) => void = () => {};
        instance[method].mockReturnValue(new Promise((resolve) => (resolveWrite = resolve)));
        const session = createSession({ minInterval: 0 });
        const controller = new AbortController();
        const request = session[method]("/tickets", { x: 1 }, { signal: controller.signal });
        for (let turn = 0; turn < 25 && !instance[method].mock.calls.length; turn++) {
          await Promise.resolve();
        }
        expect(instance[method]).toHaveBeenCalledTimes(1);

        controller.abort();
        resolveWrite({ data: { ok: true } });
        await expect(request).resolves.toMatchObject({ data: { ok: true } });
        expect(instance[method]).toHaveBeenCalledWith(
          "/tickets",
          { x: 1 },
          { _dispatchSignal: controller.signal, _dispatchReady: true }
        );
      }
    );

    it("abort during minute-reset wait rejects with AbortError", async () => {
      instance.get.mockResolvedValue({
        data: {},
        headers: {
          date: NOW.toUTCString(),
          "x-ratelimit-remaining-minute": "0",
          "x-ratelimit-reset-minute": new Date(NOW.getTime() + 30_000).toUTCString()
        }
      });
      const session = createSession();
      await session.get("/a");

      const controller = new AbortController();
      const second = session.get("/b", {}, { signal: controller.signal });
      const assertion = expect(second).rejects.toMatchObject({ name: "AbortError" });
      await jest.advanceTimersByTimeAsync(10_000);
      controller.abort();
      await assertion;

      await jest.advanceTimersByTimeAsync(60_000);
      expect(instance.get).toHaveBeenCalledTimes(1);
      expect(jest.getTimerCount()).toBe(0);
    });

    it("abort during the retry backoff rejects with AbortError", async () => {
      instance.get.mockRejectedValue({ isAxiosError: true, response: { status: 503 } });
      const session = createSession({ retryBaseDelay: 10_000 });
      const controller = new AbortController();

      const request = session.get("/a", {}, { signal: controller.signal });
      const assertion = expect(request).rejects.toMatchObject({ name: "AbortError" });
      await jest.advanceTimersByTimeAsync(100);
      controller.abort();
      await assertion;

      await jest.advanceTimersByTimeAsync(60_000);
      expect(instance.get).toHaveBeenCalledTimes(1);
    });

    it("axios receives the signal", async () => {
      instance.get.mockResolvedValue({ data: {} });
      instance.post.mockResolvedValue({ data: {} });
      instance.patch.mockResolvedValue({ data: {} });
      const session = createSession();
      const { signal } = new AbortController();

      await session.get("/a", { p: 1 }, { signal });
      await session.post("/b", { x: 1 }, { signal });
      await session.patch("/c", { y: 2 }, { signal });

      expect(instance.get).toHaveBeenCalledWith("/a", {
        params: { p: 1 },
        signal,
        _dispatchReady: true
      });
      expect(instance.post).toHaveBeenCalledWith(
        "/b",
        { x: 1 },
        { _dispatchSignal: signal, _dispatchReady: true }
      );
      expect(instance.patch).toHaveBeenCalledWith(
        "/c",
        { y: 2 },
        { _dispatchSignal: signal, _dispatchReady: true }
      );
    });

    it("an aborted axios request is not retried", async () => {
      const controller = new AbortController();
      instance.get.mockImplementation(() => {
        controller.abort();
        return Promise.reject({ isAxiosError: true, code: "ERR_CANCELED" });
      });
      const session = createSession();

      await expect(session.get("/a", {}, { signal: controller.signal })).rejects.toMatchObject({
        name: "AbortError"
      });
      expect(instance.get).toHaveBeenCalledTimes(1);
    });

    it("cached load is not aborted by one waiter", async () => {
      let resolveLoad: (value: unknown) => void = () => {};
      instance.get.mockReturnValue(new Promise((resolve) => (resolveLoad = resolve)));
      const session = createSession();
      const ttl = { cacheTtlMs: 60_000 };
      const first = new AbortController();
      const second = new AbortController();

      const a = session.get("/systems", {}, { ...ttl, signal: first.signal });
      const b = session.get("/systems", {}, { ...ttl, signal: second.signal });
      const aAssertion = expect(a).rejects.toMatchObject({ name: "AbortError" });
      await jest.advanceTimersByTimeAsync(0);
      first.abort();
      await aAssertion;

      expect(instance.get).toHaveBeenCalledTimes(1);
      expect(instance.get).toHaveBeenCalledWith("/systems", {
        params: {},
        signal: undefined,
        _dispatchReady: true
      });
      resolveLoad({ status: 200, data: { ok: true } });
      await expect(b).resolves.toEqual({ status: 200, data: { ok: true } });

      const cached = await session.get("/systems", {}, ttl);
      expect(cached.data).toEqual({ ok: true });
      expect(instance.get).toHaveBeenCalledTimes(1);
    });

    it("removes the abort listeners when waits finish", async () => {
      instance.get.mockResolvedValue({ data: {} });
      const session = createSession({ minInterval: 100 });
      const controller = new AbortController();
      const remove = jest.spyOn(controller.signal, "removeEventListener");
      const add = jest.spyOn(controller.signal, "addEventListener");

      const both = Promise.all([
        session.get("/a", {}, { signal: controller.signal }),
        session.get("/b", {}, { signal: controller.signal })
      ]);
      await jest.advanceTimersByTimeAsync(200);
      await both;

      expect(add.mock.calls.length).toBeGreaterThan(0);
      expect(remove).toHaveBeenCalledTimes(add.mock.calls.length);
    });
  });

  describe("rate limit headers", () => {
    const NOW = new Date("2016-02-25T10:31:57.000Z");
    const resetIn = (ms: number): string => new Date(NOW.getTime() + ms).toUTCString();

    beforeEach(() => {
      jest.useFakeTimers();
      jest.setSystemTime(NOW);
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it("remaining minute 0 delays next request until reset", async () => {
      instance.get.mockResolvedValue({
        data: {},
        headers: {
          "x-ratelimit-remaining-minute": "0",
          "x-ratelimit-reset-minute": resetIn(30_000)
        }
      });
      const session = createSession();

      const first = session.get("/a");
      await jest.advanceTimersByTimeAsync(0);
      await first;
      const second = session.get("/b");

      await jest.advanceTimersByTimeAsync(29_999);
      expect(instance.get).toHaveBeenCalledTimes(1);

      await jest.advanceTimersByTimeAsync(1);
      expect(instance.get).toHaveBeenCalledTimes(2);
      await second;
    });

    it("callers already queued also wait for the reset", async () => {
      instance.get.mockResolvedValue({
        data: {},
        headers: {
          "x-ratelimit-remaining-minute": "0",
          "x-ratelimit-reset-minute": resetIn(30_000)
        }
      });
      const session = createSession({ minInterval: 100 });

      const all = Promise.all([session.get("/a"), session.get("/b")]);

      await jest.advanceTimersByTimeAsync(29_999);
      expect(instance.get).toHaveBeenCalledTimes(1);

      await jest.advanceTimersByTimeAsync(1);
      expect(instance.get).toHaveBeenCalledTimes(2);
      await all;
    });

    it("remaining minute above 0 does not delay", async () => {
      instance.get.mockResolvedValue({
        data: {},
        headers: {
          "x-ratelimit-remaining-minute": "4",
          "x-ratelimit-reset-minute": resetIn(30_000)
        }
      });
      const session = createSession();

      const both = Promise.all([session.get("/a"), session.get("/b")]);
      await jest.advanceTimersByTimeAsync(0);

      expect(instance.get).toHaveBeenCalledTimes(2);
      await both;
    });

    it("the minute wait is capped at 65 seconds", async () => {
      instance.get.mockResolvedValue({
        data: {},
        headers: {
          "x-ratelimit-remaining-minute": "0",
          "x-ratelimit-reset-minute": resetIn(3_600_000)
        }
      });
      const session = createSession();

      const first = session.get("/a");
      await jest.advanceTimersByTimeAsync(0);
      await first;
      const second = session.get("/b");

      await jest.advanceTimersByTimeAsync(64_999);
      expect(instance.get).toHaveBeenCalledTimes(1);

      await jest.advanceTimersByTimeAsync(1);
      expect(instance.get).toHaveBeenCalledTimes(2);
      await second;
    });

    it("429 with remaining day 0 throws QuotaExhaustedError without retry", async () => {
      const resetDay = "Fri, 26 Feb 2016 10:31:31 GMT";
      instance.get.mockRejectedValue({
        isAxiosError: true,
        response: {
          status: 429,
          headers: { "x-ratelimit-remaining-day": "0", "x-ratelimit-reset-day": resetDay }
        }
      });
      const session = createSession();

      const request = session.get("/a");
      const assertion = expect(request).rejects.toBeInstanceOf(QuotaExhaustedError);
      await jest.advanceTimersByTimeAsync(0);
      await assertion;

      await expect(request).rejects.toMatchObject({ resetAt: resetDay });
      expect(instance.get).toHaveBeenCalledTimes(1);
    });

    describe("daily quota state", () => {
      const DAY_RESET = "Fri, 26 Feb 2016 10:31:31 GMT";
      const quotaError = (extra: Record<string, string> = {}): unknown => ({
        isAxiosError: true,
        response: {
          status: 429,
          headers: {
            "x-ratelimit-remaining-day": "0",
            "x-ratelimit-reset-day": DAY_RESET,
            ...extra
          }
        }
      });

      it("rejects later requests without a request until the day reset", async () => {
        instance.get.mockRejectedValueOnce(quotaError()).mockResolvedValue({ data: {} });
        const session = createSession({ minInterval: 100 });

        const first = session.get("/a");
        const assertion = expect(first).rejects.toBeInstanceOf(QuotaExhaustedError);
        await jest.advanceTimersByTimeAsync(0);
        await assertion;

        await expect(session.get("/b")).rejects.toMatchObject({
          name: "QuotaExhaustedError",
          resetAt: DAY_RESET
        });
        await expect(session.post("/tickets", {})).rejects.toBeInstanceOf(QuotaExhaustedError);
        expect(instance.get).toHaveBeenCalledTimes(1);
        expect(instance.post).not.toHaveBeenCalled();
      });

      it("lets requests through again after the reset time", async () => {
        instance.get.mockRejectedValueOnce(quotaError()).mockResolvedValue({ data: { ok: true } });
        const session = createSession();

        const first = session.get("/a");
        const assertion = expect(first).rejects.toBeInstanceOf(QuotaExhaustedError);
        await jest.advanceTimersByTimeAsync(0);
        await assertion;

        const resetMs = Date.parse(DAY_RESET) - NOW.getTime();
        await jest.advanceTimersByTimeAsync(resetMs - 1);
        await expect(session.get("/b")).rejects.toBeInstanceOf(QuotaExhaustedError);
        expect(instance.get).toHaveBeenCalledTimes(1);

        await jest.advanceTimersByTimeAsync(1);
        await expect(session.get("/c")).resolves.toMatchObject({ data: { ok: true } });
        expect(instance.get).toHaveBeenCalledTimes(2);
      });

      it("a 200 with remaining day 0 blocks the next call", async () => {
        instance.get.mockResolvedValue({
          data: {},
          headers: {
            "x-ratelimit-remaining-day": "0",
            "x-ratelimit-reset-day": DAY_RESET
          }
        });
        const session = createSession();

        await expect(session.get("/a")).resolves.toBeDefined();
        await expect(session.get("/b")).rejects.toMatchObject({ resetAt: DAY_RESET });
        expect(instance.get).toHaveBeenCalledTimes(1);
      });

      it("blocks for 60 seconds when the reset time is missing", async () => {
        instance.get
          .mockRejectedValueOnce({
            isAxiosError: true,
            response: { status: 429, headers: { "x-ratelimit-remaining-day": "0" } }
          })
          .mockResolvedValue({ data: {} });
        const session = createSession();

        const first = session.get("/a");
        const assertion = expect(first).rejects.toBeInstanceOf(QuotaExhaustedError);
        await jest.advanceTimersByTimeAsync(0);
        await assertion;

        await jest.advanceTimersByTimeAsync(59_999);
        await expect(session.get("/b")).rejects.toMatchObject({ resetAt: null });
        await jest.advanceTimersByTimeAsync(1);
        await expect(session.get("/c")).resolves.toBeDefined();
        expect(instance.get).toHaveBeenCalledTimes(2);
      });

      it("quota block never shrinks", async () => {
        instance.get
          .mockResolvedValueOnce({
            data: {},
            headers: {
              "x-ratelimit-remaining-day": "0",
              "x-ratelimit-reset-day": new Date(NOW.getTime() + 86_400_000).toUTCString()
            }
          })
          .mockResolvedValue({ data: {} });
        const session = createSession();

        await session.get("/a");
        // Simulates a later response that reports no usable reset time.
        const track = session as unknown as {
          trackDailyQuota: (response: { headers?: unknown }) => boolean;
        };
        track.trackDailyQuota({ headers: { "x-ratelimit-remaining-day": "0" } });

        await jest.advanceTimersByTimeAsync(60_001);
        await expect(session.get("/b")).rejects.toBeInstanceOf(QuotaExhaustedError);
        await jest.advanceTimersByTimeAsync(86_400_000 - 60_001);
        await expect(session.get("/c")).resolves.toBeDefined();
      });

      it("caps the block at 24 hours", async () => {
        instance.get
          .mockRejectedValueOnce(
            quotaError({ "x-ratelimit-reset-day": "Fri, 26 Feb 2027 10:31:31 GMT" })
          )
          .mockResolvedValue({ data: {} });
        const session = createSession();

        const first = session.get("/a");
        const assertion = expect(first).rejects.toBeInstanceOf(QuotaExhaustedError);
        await jest.advanceTimersByTimeAsync(0);
        await assertion;

        await jest.advanceTimersByTimeAsync(24 * 3_600_000);
        await expect(session.get("/b")).resolves.toBeDefined();
      });

      it("measures the day reset against the server Date header", async () => {
        const serverNow = NOW.getTime() + 3_600_000;
        instance.get.mockRejectedValueOnce(
          quotaError({
            date: new Date(serverNow).toUTCString(),
            "x-ratelimit-reset-day": new Date(serverNow + 7_200_000).toUTCString()
          })
        );
        instance.get.mockResolvedValue({ data: {} });
        const session = createSession();

        const first = session.get("/a");
        const assertion = expect(first).rejects.toBeInstanceOf(QuotaExhaustedError);
        await jest.advanceTimersByTimeAsync(0);
        await assertion;

        await jest.advanceTimersByTimeAsync(7_200_000 - 1);
        await expect(session.get("/b")).rejects.toBeInstanceOf(QuotaExhaustedError);
        await jest.advanceTimersByTimeAsync(1);
        await expect(session.get("/c")).resolves.toBeDefined();
      });
    });

    it("measures the minute reset against the server Date header", async () => {
      const serverNow = NOW.getTime() + 3_600_000;
      instance.get.mockResolvedValue({
        data: {},
        headers: {
          date: new Date(serverNow).toUTCString(),
          "x-ratelimit-remaining-minute": "0",
          "x-ratelimit-reset-minute": new Date(serverNow + 30_000).toUTCString()
        }
      });
      const session = createSession();

      const first = session.get("/a");
      await jest.advanceTimersByTimeAsync(0);
      await first;
      const second = session.get("/b");

      await jest.advanceTimersByTimeAsync(29_999);
      expect(instance.get).toHaveBeenCalledTimes(1);
      await jest.advanceTimersByTimeAsync(1);
      expect(instance.get).toHaveBeenCalledTimes(2);
      await second;
    });

    it("post 429 with remaining day 0 throws QuotaExhaustedError after one call", async () => {
      instance.post.mockRejectedValue({
        isAxiosError: true,
        response: { status: 429, headers: { "x-ratelimit-remaining-day": "0" } }
      });
      const session = createSession();

      const request = session.post("/tickets", {});
      const assertion = expect(request).rejects.toMatchObject({ resetAt: null });
      await jest.advanceTimersByTimeAsync(0);
      await assertion;

      expect(instance.post).toHaveBeenCalledTimes(1);
    });

    it("repeated 429s with reset headers stop after maxRetries attempts", async () => {
      instance.get.mockImplementation(() =>
        Promise.reject({
          isAxiosError: true,
          response: {
            status: 429,
            headers: {
              "x-ratelimit-remaining-minute": "0",
              "x-ratelimit-reset-minute": resetIn(10_000),
              "x-ratelimit-remaining-day": "100"
            }
          }
        })
      );
      const session = createSession({ maxRetries: 3 });

      const request = session.get("/a");
      const assertion = expect(request).rejects.toMatchObject({
        response: { status: 429 }
      });
      await jest.advanceTimersByTimeAsync(10_000);
      await jest.advanceTimersByTimeAsync(10_000);
      await jest.advanceTimersByTimeAsync(60_000);
      await assertion;

      expect(instance.get).toHaveBeenCalledTimes(3);
    });

    it("429 waits for minute reset before retry", async () => {
      instance.get
        .mockRejectedValueOnce({
          isAxiosError: true,
          response: {
            status: 429,
            headers: {
              "x-ratelimit-remaining-minute": "0",
              "x-ratelimit-reset-minute": resetIn(10_000),
              "x-ratelimit-remaining-day": "328"
            }
          }
        })
        .mockResolvedValueOnce({ data: { ok: true } });
      const session = createSession();

      const request = session.get("/a");

      await jest.advanceTimersByTimeAsync(9_999);
      expect(instance.get).toHaveBeenCalledTimes(1);

      await jest.advanceTimersByTimeAsync(1);
      expect(instance.get).toHaveBeenCalledTimes(2);
      await expect(request).resolves.toMatchObject({ data: { ok: true } });
    });

    it("429 without rate limit headers falls back to backoff", async () => {
      instance.get
        .mockRejectedValueOnce({ isAxiosError: true, response: { status: 429 } })
        .mockResolvedValueOnce({ data: { ok: true } });
      const session = createSession({ retryBaseDelay: 500 });

      const request = session.get("/a");

      await jest.advanceTimersByTimeAsync(0);
      expect(instance.get).toHaveBeenCalledTimes(1);

      await jest.advanceTimersByTimeAsync(700);
      expect(instance.get).toHaveBeenCalledTimes(2);
      await request;
    });

    it("429 with a reset-minute in the past falls back to backoff", async () => {
      instance.get
        .mockRejectedValueOnce({
          isAxiosError: true,
          response: {
            status: 429,
            headers: { "x-ratelimit-reset-minute": resetIn(-5_000) }
          }
        })
        .mockResolvedValueOnce({ data: { ok: true } });
      const session = createSession({ retryBaseDelay: 500 });

      const request = session.get("/a");

      await jest.advanceTimersByTimeAsync(0);
      expect(instance.get).toHaveBeenCalledTimes(1);

      await jest.advanceTimersByTimeAsync(700);
      expect(instance.get).toHaveBeenCalledTimes(2);
      await request;
    });

    it("post is retried on 429 after the minute reset", async () => {
      instance.post
        .mockRejectedValueOnce({
          isAxiosError: true,
          response: { status: 429, headers: { "x-ratelimit-reset-minute": resetIn(5_000) } }
        })
        .mockResolvedValueOnce({ data: { id: "T1" } });
      const session = createSession();

      const request = session.post("/tickets", {});

      await jest.advanceTimersByTimeAsync(4_999);
      expect(instance.post).toHaveBeenCalledTimes(1);

      await jest.advanceTimersByTimeAsync(1);
      expect(instance.post).toHaveBeenCalledTimes(2);
      await request;
    });
  });

  describe("metadata cache", () => {
    const ttl = { cacheTtlMs: 60_000 };

    it("cached get sends one request for two calls", async () => {
      instance.get.mockResolvedValue({ data: { n: 1 } });
      const session = createSession();

      const first = await session.get("/systems", {}, ttl);
      const second = await session.get("/systems", {}, ttl);

      expect(instance.get).toHaveBeenCalledTimes(1);
      expect(second).toBe(first);
    });

    it("cache stores only status and data", async () => {
      instance.get.mockResolvedValue({
        status: 200,
        data: { n: 1 },
        headers: { "x-test": "1" },
        config: { headers: { Authorization: "Bearer secret" } },
        request: {}
      });
      const session = createSession();

      const first = await session.get("/systems", {}, ttl);
      const second = await session.get("/systems", {}, ttl);

      expect(first).toEqual({ status: 200, data: { n: 1 } });
      expect(first).not.toHaveProperty("config");
      expect(second).toBe(first);
      expect(instance.get).toHaveBeenCalledTimes(1);
    });

    it("cache false sends every request", async () => {
      instance.get.mockResolvedValue({ data: {} });
      const session = createSession({ cache: false });

      await session.get("/systems", {}, ttl);
      await session.get("/systems", {}, ttl);

      expect(instance.get).toHaveBeenCalledTimes(2);
    });

    it("different params use different cache entries", async () => {
      instance.get.mockResolvedValue({ data: {} });
      const session = createSession();

      await session.get("/systems", { a: 1 }, ttl);
      await session.get("/systems", { a: 2 }, ttl);
      await session.get("/systems", { a: 1 }, ttl);

      expect(instance.get).toHaveBeenCalledTimes(2);
    });

    it("param order and undefined values do not change the cache key", async () => {
      instance.get.mockResolvedValue({ data: {} });
      const session = createSession();

      await session.get("/systems", { a: 1, b: 2, c: undefined }, ttl);
      await session.get("/systems", { b: 2, a: 1 }, ttl);

      expect(instance.get).toHaveBeenCalledTimes(1);
    });

    it("get without cacheTtlMs is never cached", async () => {
      instance.get.mockResolvedValue({ data: {} });
      const session = createSession();

      await session.get("/systems");
      await session.get("/systems");

      expect(instance.get).toHaveBeenCalledTimes(2);
    });

    it("reloads after the ttl elapsed", async () => {
      jest.useFakeTimers();
      try {
        instance.get.mockResolvedValue({ data: {} });
        const session = createSession();

        await session.get("/systems", {}, ttl);
        await jest.advanceTimersByTimeAsync(60_000);
        await session.get("/systems", {}, ttl);

        expect(instance.get).toHaveBeenCalledTimes(2);
      } finally {
        jest.useRealTimers();
      }
    });

    it("abort during pending authentication rejects immediately without blocking other callers", async () => {
      let resolveLogin!: (value: unknown) => void;
      mockedAxios.post.mockReturnValue(
        new Promise((resolve) => {
          resolveLogin = resolve;
        })
      );
      instance.get.mockResolvedValue({ data: { ok: true } });
      const session = createSession({ minInterval: 0 });
      const controller = new AbortController();

      const first = session.get("/a", {}, { signal: controller.signal });
      const second = session.get("/b");

      controller.abort();
      await expect(first).rejects.toMatchObject({ name: "AbortError" });

      resolveLogin({ data: { access_token: "token-1", expires_in: 3600 } });
      await expect(second).resolves.toEqual({ status: undefined, data: { ok: true } });
      expect(mockedAxios.post).toHaveBeenCalledTimes(1);
    });

    it("cancelled queued requests do not reserve ghost throttle slots", async () => {
      jest.useFakeTimers();
      try {
        const dispatchTimes: number[] = [];
        instance.get.mockImplementation(async () => {
          dispatchTimes.push(Date.now());
          return { data: { ok: true } };
        });
        const session = createSession({ minInterval: 1000 });
        await session.get("/first");
        const firstTime = dispatchTimes[0];

        const c1 = new AbortController();
        const c2 = new AbortController();
        const cancelled1 = session.get("/c1", {}, { signal: c1.signal });
        const cancelled2 = session.get("/c2", {}, { signal: c2.signal });
        const nextValid = session.get("/next");

        c1.abort();
        c2.abort();
        await expect(cancelled1).rejects.toMatchObject({ name: "AbortError" });
        await expect(cancelled2).rejects.toMatchObject({ name: "AbortError" });

        await jest.advanceTimersByTimeAsync(1000);
        await nextValid;

        expect(dispatchTimes[1] - firstTime).toBe(1000);
      } finally {
        jest.useRealTimers();
      }
    });

    it("a failed request is not cached", async () => {
      instance.get
        .mockRejectedValueOnce({ isAxiosError: true, response: { status: 404 } })
        .mockResolvedValueOnce({ data: { ok: true } });
      const session = createSession();

      await expect(session.get("/systems/X", {}, ttl)).rejects.toBeDefined();
      const result = await session.get("/systems/X", {}, ttl);

      expect(result.data).toEqual({ ok: true });
      expect(instance.get).toHaveBeenCalledTimes(2);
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
