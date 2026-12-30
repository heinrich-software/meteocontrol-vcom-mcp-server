import {
  BASE_URL,
  HttpError,
  HttpSession,
  QuotaExhaustedError,
  isResponseTooLarge
} from "./HttpSession";
import { VcomClientConfig } from "./types";

function jsonResponse(
  data: unknown = {},
  status = 200,
  headers: Record<string, string> = {}
): Response {
  const body = data === undefined ? "" : typeof data === "string" ? data : JSON.stringify(data);
  return new Response(body, {
    status,
    headers: { "content-type": "application/json", ...headers }
  });
}

function urlOf(input: Parameters<typeof fetch>[0]): string {
  return typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
}

describe("HttpSession", () => {
  let fetchMock: jest.SpyInstance;
  let loginHandler: (init?: RequestInit) => Promise<Response> | Response;
  let apiHandler: (url: string, init?: RequestInit) => Promise<Response> | Response;

  const baseConfig: VcomClientConfig = {
    username: "test-user",
    password: "test-password",
    minInterval: 0,
    retryBaseDelay: 1
  };

  const createSession = (config: VcomClientConfig = {}): HttpSession =>
    new HttpSession("test-api-key", { ...baseConfig, ...config });

  const loginCalls = () =>
    fetchMock.mock.calls.filter(([input]) => urlOf(input) === `${BASE_URL}/login`);

  const apiCalls = () =>
    fetchMock.mock.calls.filter(([input]) => urlOf(input) !== `${BASE_URL}/login`);

  const loginBody = (index: number): string => String(loginCalls()[index][1]?.body ?? "");

  const loginParams = (index: number): Record<string, string> =>
    Object.fromEntries(new URLSearchParams(loginBody(index)));

  beforeEach(() => {
    loginHandler = () => jsonResponse({ access_token: "token-1" });
    apiHandler = () => jsonResponse({});
    fetchMock = jest.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const url = urlOf(input);
      if (url === `${BASE_URL}/login`) return Promise.resolve(loginHandler(init));
      return Promise.resolve(apiHandler(url, init));
    });
  });

  afterEach(() => {
    fetchMock.mockRestore();
  });

  describe("retry policy", () => {
    it("post is not retried on 502", async () => {
      apiHandler = () => jsonResponse({}, 502);

      await expect(createSession().post("/tickets", { a: 1 })).rejects.toMatchObject({
        name: "HttpError",
        status: 502
      });
      expect(apiCalls()).toHaveLength(1);
    });

    it("post is not retried on network error", async () => {
      apiHandler = () => Promise.reject(new TypeError("fetch failed"));

      await expect(createSession().post("/tickets", {})).rejects.toMatchObject({
        name: "HttpError",
        isNetworkError: true
      });
      expect(apiCalls()).toHaveLength(1);
    });

    it("post is retried on 429", async () => {
      let count = 0;
      apiHandler = () => (++count === 1 ? jsonResponse({}, 429) : jsonResponse({ id: "T1" }));

      const result = await createSession().post("/tickets", {});

      expect(apiCalls()).toHaveLength(2);
      expect(result.data).toEqual({ id: "T1" });
    });

    it("get is retried on 503 up to maxRetries", async () => {
      apiHandler = () => jsonResponse({}, 503);

      await expect(createSession({ maxRetries: 3 }).get("/systems")).rejects.toMatchObject({
        status: 503
      });
      expect(apiCalls()).toHaveLength(3);
    });

    it("get is not retried when the response exceeds the size limit", async () => {
      apiHandler = () => jsonResponse({ big: "x".repeat(500) });

      await expect(createSession({ maxResponseBytes: 100 }).get("/systems")).rejects.toMatchObject({
        name: "HttpError",
        responseTooLarge: true
      });
      expect(apiCalls()).toHaveLength(1);
    });

    it("patch retries on 429 but not on 503 or network errors", async () => {
      let count = 0;
      apiHandler = () => (++count === 1 ? jsonResponse({}, 429) : jsonResponse({ ok: true }));

      const result = await createSession({ maxRetries: 3 }).patch("/tickets/1", {});
      expect(apiCalls()).toHaveLength(2);
      expect(result.data).toEqual({ ok: true });

      apiHandler = () => jsonResponse({}, 503);
      await expect(createSession({ maxRetries: 3 }).patch("/tickets/1", {})).rejects.toMatchObject({
        status: 503
      });
      expect(apiCalls()).toHaveLength(3);

      apiHandler = () => Promise.reject(new TypeError("ECONNRESET"));
      await expect(createSession({ maxRetries: 3 }).patch("/tickets/1", {})).rejects.toMatchObject({
        isNetworkError: true
      });
      expect(apiCalls()).toHaveLength(4);
    });
  });

  describe("authentication", () => {
    it("login is single-flight under concurrent requests", async () => {
      let releaseLogin!: () => void;
      loginHandler = () =>
        new Promise((resolve) => {
          releaseLogin = () => resolve(jsonResponse({ access_token: "token-1" }));
        });
      apiHandler = () => jsonResponse("replayed");
      const session = createSession();

      const pending = Promise.all(Array.from({ length: 5 }, () => session.get("/systems")));
      while (!releaseLogin) await Promise.resolve();
      releaseLogin();
      const results = await pending;

      expect(loginCalls()).toHaveLength(1);
      expect(apiCalls()).toHaveLength(5);
      expect(results).toHaveLength(5);
    });

    it("401 does not trigger a second login when the token was already refreshed", async () => {
      let loginCount = 0;
      loginHandler = () => jsonResponse({ access_token: `token-${++loginCount}` });
      let seen = 0;
      apiHandler = (_url, init) => {
        const auth = (init?.headers as Record<string, string>)?.Authorization;
        if (auth === "Bearer token-1" && seen < 2) {
          seen++;
          return jsonResponse({}, 401);
        }
        return jsonResponse({ auth });
      };
      const session = createSession();
      await session.get("/warmup");
      seen = 0;
      const [first, second] = await Promise.all([session.get("/a"), session.get("/b")]);

      expect(loginCalls()).toHaveLength(2);
      expect(first.data).toEqual({ auth: "Bearer token-2" });
      expect(second.data).toEqual({ auth: "Bearer token-2" });
    });

    it("401 with the current token clears it and logs in again", async () => {
      let loginCount = 0;
      loginHandler = () => jsonResponse({ access_token: `token-${++loginCount}` });
      let firstCall = true;
      apiHandler = (_url, init) => {
        if (firstCall) {
          firstCall = false;
          return jsonResponse({}, 401);
        }
        return jsonResponse({ auth: (init?.headers as Record<string, string>)?.Authorization });
      };
      const session = createSession();
      const result = await session.get("/systems");

      expect(loginCalls()).toHaveLength(2);
      expect(result.data).toEqual({ auth: "Bearer token-2" });
    });

    it("replay is not repeated when the replayed request also returns 401", async () => {
      let loginCount = 0;
      loginHandler = () => jsonResponse({ access_token: `token-${++loginCount}` });
      apiHandler = () => jsonResponse({}, 401);
      const session = createSession();

      await expect(session.get("/systems")).rejects.toMatchObject({ status: 401 });
      expect(loginCalls()).toHaveLength(2);
      expect(apiCalls()).toHaveLength(2);
    });

    it("failed login rejects all waiters and leaves no stale promise", async () => {
      let attempt = 0;
      loginHandler = () => {
        attempt++;
        if (attempt === 1) return Promise.reject(new TypeError("boom"));
        return jsonResponse({ access_token: "token-2" });
      };
      apiHandler = () => jsonResponse("ok");
      const session = createSession();

      const settled = await Promise.allSettled([
        session.get("/a"),
        session.get("/b"),
        session.get("/c")
      ]);

      expect(settled.every((s) => s.status === "rejected")).toBe(true);
      expect(loginCalls()).toHaveLength(1);

      await expect(session.get("/d")).resolves.toMatchObject({ data: "ok" });
      expect(loginCalls()).toHaveLength(2);
    });

    it("login sends expected headers and redirect manual", async () => {
      const session = createSession();
      await session.get("/systems");

      const [url, init] = loginCalls()[0];
      expect(url).toBe(`${BASE_URL}/login`);
      expect(init).toMatchObject({
        method: "POST",
        redirect: "manual",
        headers: expect.objectContaining({
          "X-API-KEY": "test-api-key",
          "Content-Type": "application/x-www-form-urlencoded"
        })
      });
    });

    it.each([[{}], [{ access_token: "" }], [{ access_token: 5 }], [""]])(
      "login without a valid token fails and sets no token (%j)",
      async (payload) => {
        let attempt = 0;
        loginHandler = () =>
          ++attempt === 1 ? jsonResponse(payload) : jsonResponse({ access_token: "token-2" });
        apiHandler = (_url, init) =>
          jsonResponse({ auth: (init?.headers as Record<string, string>)?.Authorization });
        const session = createSession();

        await expect(session.get("/systems")).rejects.toThrow(
          "Login succeeded but no access token was returned by the MeteoControl API."
        );

        const result = await session.get("/systems");
        expect(loginCalls()).toHaveLength(2);
        expect(result.data).toEqual({ auth: "Bearer token-2" });
      }
    );

    it("maps a 401 on login to a credentials error", async () => {
      loginHandler = () => jsonResponse({}, 401);
      const session = createSession();

      await expect(session.get("/systems")).rejects.toThrow(
        "Invalid MeteoControl username or password."
      );
    });

    it("rejects missing username or password before sending login", async () => {
      const session = new HttpSession("test-api-key", { minInterval: 0 });
      await expect(session.get("/systems")).rejects.toThrow(
        "METEOCONTROL_USERNAME or METEOCONTROL_PASSWORD is not configured."
      );
      expect(loginCalls()).toHaveLength(0);
    });
  });

  describe("OAuth login", () => {
    const OAUTH_SECRET = "AYB=~9_f-BvNoLt8+x=3maCq)>/?@Nom";
    const tokenPayload = (
      accessToken: string,
      expiresIn: number | undefined,
      refreshToken?: string
    ) =>
      jsonResponse({
        access_token: accessToken,
        expires_in: expiresIn,
        refresh_token: refreshToken
      });

    beforeEach(() => {
      jest.useFakeTimers();
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it("password grant sends client_id and client_secret", async () => {
      await createSession().get("/systems");

      expect(loginParams(0)).toEqual({
        grant_type: "password",
        username: "test-user",
        password: "test-password",
        client_id: "vcom-api",
        client_secret: OAUTH_SECRET
      });
    });

    it("clientId and clientSecret can be overridden", async () => {
      await createSession({ clientId: "x", clientSecret: "y" }).get("/systems");

      expect(loginBody(0)).toContain("client_id=x&client_secret=y");
    });

    it("expired token is refreshed with refresh_token grant", async () => {
      let count = 0;
      loginHandler = () =>
        ++count === 1
          ? tokenPayload("token-1", 120, "refresh-1")
          : tokenPayload("token-2", 120, "refresh-2");
      apiHandler = (_url, init) =>
        jsonResponse({ auth: (init?.headers as Record<string, string>)?.Authorization });
      const session = createSession();
      await session.get("/systems");

      await jest.advanceTimersByTimeAsync(59_000);
      await session.get("/systems");
      expect(loginCalls()).toHaveLength(1);

      await jest.advanceTimersByTimeAsync(2_000);
      const result = await session.get("/systems");

      expect(loginCalls()).toHaveLength(2);
      expect(loginParams(1)).toEqual({
        grant_type: "refresh_token",
        refresh_token: "refresh-1",
        client_id: "vcom-api",
        client_secret: OAUTH_SECRET
      });
      expect(result.data).toEqual({ auth: "Bearer token-2" });
    });

    it("the new refresh token replaces the old one", async () => {
      let count = 0;
      loginHandler = () => {
        count++;
        return tokenPayload(`token-${count}`, 120, `refresh-${count}`);
      };
      const session = createSession();
      await session.get("/systems");
      await jest.advanceTimersByTimeAsync(61_000);
      await session.get("/systems");
      await jest.advanceTimersByTimeAsync(61_000);
      await session.get("/systems");

      expect(loginParams(2).refresh_token).toBe("refresh-2");
    });

    it("refresh failure falls back to password grant", async () => {
      let count = 0;
      loginHandler = () => {
        count++;
        if (count === 1) return tokenPayload("token-1", 120, "refresh-1");
        if (count === 2) return jsonResponse({}, 400);
        return tokenPayload("token-2", 120, "refresh-2");
      };
      apiHandler = (_url, init) =>
        jsonResponse({ auth: (init?.headers as Record<string, string>)?.Authorization });
      const session = createSession();
      await session.get("/systems");
      await jest.advanceTimersByTimeAsync(61_000);

      const result = await session.get("/systems");

      expect(loginCalls()).toHaveLength(3);
      expect(loginParams(1).grant_type).toBe("refresh_token");
      expect(loginParams(2).grant_type).toBe("password");
      expect(result.data).toEqual({ auth: "Bearer token-2" });
    });

    it("a failed refresh clears the refresh token", async () => {
      let count = 0;
      loginHandler = () => {
        count++;
        if (count === 1) return tokenPayload("token-1", 120, "refresh-1");
        if (count === 2) return jsonResponse({}, 401);
        return tokenPayload(`token-${count}`, 120);
      };
      const session = createSession();
      await session.get("/systems");
      await jest.advanceTimersByTimeAsync(61_000);
      await session.get("/systems");
      await jest.advanceTimersByTimeAsync(61_000);
      await session.get("/systems");

      expect(loginParams(3).grant_type).toBe("password");
    });

    it("refresh failing with a server error keeps the refresh token and surfaces the error", async () => {
      let count = 0;
      loginHandler = () => {
        count++;
        if (count === 1) return tokenPayload("token-1", 120, "refresh-1");
        if (count === 2) return jsonResponse({}, 503);
        return tokenPayload("token-2", 120, "refresh-2");
      };
      const session = createSession();
      await session.get("/systems");
      await jest.advanceTimersByTimeAsync(61_000);

      await expect(session.get("/systems")).rejects.toMatchObject({
        name: "OAuthRequestError",
        message: "MeteoControl OAuth request failed.",
        status: 503
      });
      await session.get("/systems");

      expect(loginParams(2)).toEqual(
        expect.objectContaining({ grant_type: "refresh_token", refresh_token: "refresh-1" })
      );
    });

    it("parallel requests during expiry trigger one refresh", async () => {
      let count = 0;
      loginHandler = () =>
        ++count === 1
          ? tokenPayload("token-1", 120, "refresh-1")
          : tokenPayload("token-2", 120, "refresh-2");
      const session = createSession();
      await session.get("/systems");
      await jest.advanceTimersByTimeAsync(61_000);

      await Promise.all(Array.from({ length: 5 }, () => session.get("/systems")));

      expect(loginCalls()).toHaveLength(2);
      expect(loginParams(1).grant_type).toBe("refresh_token");
    });

    it.each([[undefined], [0], [-5], [Number.NaN]])(
      "token without a positive expires_in (%s) never expires on its own",
      async (expiresIn) => {
        loginHandler = () => tokenPayload("token-1", expiresIn, "refresh-1");
        const session = createSession();
        await session.get("/systems");

        await jest.advanceTimersByTimeAsync(10 * 24 * 3600 * 1000);
        await session.get("/systems");

        expect(loginCalls()).toHaveLength(1);
      }
    );

    it("failed login is not retried within 60 seconds", async () => {
      loginHandler = () => jsonResponse({}, 401);
      const session = createSession();
      const invalid = "Invalid MeteoControl username or password.";

      await expect(session.get("/systems")).rejects.toThrow(invalid);
      expect(loginCalls()).toHaveLength(1);

      await jest.advanceTimersByTimeAsync(59_000);
      await expect(session.get("/systems")).rejects.toThrow(invalid);
      expect(loginCalls()).toHaveLength(1);

      await jest.advanceTimersByTimeAsync(1_000);
      await expect(session.get("/systems")).rejects.toThrow(invalid);
      expect(loginCalls()).toHaveLength(2);
    });

    it("maps a 400 invalid_grant on the password grant to a credentials error with cooldown", async () => {
      loginHandler = () => jsonResponse({ error: "invalid_grant" }, 400);
      const session = createSession();
      const invalid = "Invalid MeteoControl username or password.";

      await expect(session.get("/systems")).rejects.toThrow(invalid);
      expect(loginCalls()).toHaveLength(1);

      await jest.advanceTimersByTimeAsync(59_000);
      await expect(session.get("/systems")).rejects.toThrow(invalid);
      expect(loginCalls()).toHaveLength(1);

      await jest.advanceTimersByTimeAsync(1_000);
      await expect(session.get("/systems")).rejects.toThrow(invalid);
      expect(loginCalls()).toHaveLength(2);
    });

    it("an API 401 with a refresh token uses the refresh grant and replays the request", async () => {
      let loginCount = 0;
      loginHandler = () =>
        ++loginCount === 1
          ? tokenPayload("token-1", 3600, "refresh-1")
          : tokenPayload("token-2", 3600, "refresh-2");
      let firstApi = true;
      apiHandler = (_url, init) => {
        if (firstApi) {
          firstApi = false;
          return jsonResponse({}, 401);
        }
        return jsonResponse({ auth: (init?.headers as Record<string, string>)?.Authorization });
      };
      const session = createSession();
      const result = await session.get("/systems");

      expect(loginCalls()).toHaveLength(2);
      expect(loginParams(1)).toMatchObject({
        grant_type: "refresh_token",
        refresh_token: "refresh-1"
      });
      expect(result.data).toEqual({ auth: "Bearer token-2" });
    });

    it.each([
      ["network error", () => Promise.reject(new TypeError("net")), undefined],
      ["server error", () => jsonResponse({}, 503), 503]
    ])("%s on login does not start the cooldown", async (_name, failOnce, expectedStatus) => {
      let attempt = 0;
      loginHandler = () => (++attempt === 1 ? failOnce() : tokenPayload("token-1", 3600));
      const session = createSession();

      await expect(session.get("/systems")).rejects.toMatchObject({
        name: "OAuthRequestError",
        message: "MeteoControl OAuth request failed.",
        status: expectedStatus
      });
      await session.get("/systems");

      expect(loginCalls()).toHaveLength(2);
    });

    it("never retains credentials or headers on OAuth error causes", async () => {
      loginHandler = () => jsonResponse({}, 401);
      const session = createSession({
        username: "super-secret-user",
        password: "super-secret-password"
      });

      let caught: unknown;
      try {
        await session.get("/systems");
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
      let attempt = 0;
      loginHandler = () =>
        ++attempt === 1 ? jsonResponse({}, 401) : tokenPayload("token-1", 120, "refresh-1");
      const session = createSession();

      await expect(session.get("/systems")).rejects.toThrow("Invalid MeteoControl");
      await jest.advanceTimersByTimeAsync(60_000);
      await session.get("/systems");

      expect(loginCalls()).toHaveLength(2);
    });
  });

  describe("security guards and size limits", () => {
    it("rejects protocol-relative or absolute paths", async () => {
      const session = createSession();
      await expect(session.get("https://evil.example/steal")).rejects.toThrow("Invalid API path.");
      await expect(session.get("//evil.example/steal")).rejects.toThrow("Invalid API path.");
      expect(apiCalls()).toHaveLength(0);
    });

    it("rejects oversized request bodies", async () => {
      const session = createSession({ maxResponseBytes: 50 });
      await expect(session.post("/tickets", { text: "x".repeat(100) })).rejects.toThrow(HttpError);
      expect(apiCalls()).toHaveLength(0);
    });

    it("rejects responses whose content-length exceeds maxResponseBytes", async () => {
      apiHandler = () => jsonResponse({ ok: true }, 200, { "content-length": "999999" });
      await expect(createSession({ maxResponseBytes: 100 }).get("/systems")).rejects.toMatchObject({
        name: "HttpError",
        responseTooLarge: true
      });
    });

    it("handles empty response bodies as empty string", async () => {
      apiHandler = () => new Response(null, { status: 204 });
      const res = await createSession().patch("/tickets/1", { status: "closed" });
      expect(res).toEqual({ status: 204, data: "" });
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
      const session = createSession({ minInterval: 100 });

      const all = Promise.all([session.get("/a"), session.get("/b"), session.get("/c")]);

      await jest.advanceTimersByTimeAsync(0);
      expect(apiCalls()).toHaveLength(1);

      await jest.advanceTimersByTimeAsync(99);
      expect(apiCalls()).toHaveLength(1);

      await jest.advanceTimersByTimeAsync(1);
      expect(apiCalls()).toHaveLength(2);

      await jest.advanceTimersByTimeAsync(99);
      expect(apiCalls()).toHaveLength(2);

      await jest.advanceTimersByTimeAsync(1);
      expect(apiCalls()).toHaveLength(3);
      await all;
    });

    it("default minInterval is 2000", async () => {
      const session = new HttpSession("test-api-key", { username: "u", password: "p" });

      const both = Promise.all([session.get("/a"), session.get("/b")]);

      await jest.advanceTimersByTimeAsync(1999);
      expect(apiCalls()).toHaveLength(1);

      await jest.advanceTimersByTimeAsync(1);
      expect(apiCalls()).toHaveLength(2);
      await both;
    });
  });

  describe("cancellation", () => {
    const NOW = new Date("2016-02-25T10:31:57.000Z");

    beforeEach(() => {
      jest.useFakeTimers();
      jest.setSystemTime(NOW);
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it("does not start a cached load for a pre-aborted caller", async () => {
      const session = createSession();
      const controller = new AbortController();
      controller.abort();
      await expect(
        session.get("/systems", {}, { cacheTtlMs: 1000, signal: controller.signal })
      ).rejects.toMatchObject({ name: "AbortError" });
      expect(apiCalls()).toHaveLength(0);
    });

    it("abort during throttle wait sends no request", async () => {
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
      expect(apiCalls()).toHaveLength(1);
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
      expect(apiCalls()).toHaveLength(0);
    });

    it.each(["post", "patch"] as const)(
      "does not start a %s write when cancellation occurs just before send",
      async (method) => {
        const session = createSession({ minInterval: 0 });
        const controller = new AbortController();
        const request = session[method]("/tickets", { x: 1 }, { signal: controller.signal });
        controller.abort();

        await expect(request).rejects.toMatchObject({ name: "AbortError" });
        expect(apiCalls()).toHaveLength(0);
      }
    );

    it.each(["post", "patch"] as const)(
      "does not cancel a %s write after it has been sent",
      async (method) => {
        jest.useRealTimers();
        let resolveWrite!: () => void;
        apiHandler = () =>
          new Promise<Response>((resolve) => {
            resolveWrite = () => resolve(jsonResponse({ ok: true }));
          });
        const session = createSession({ minInterval: 0 });
        const controller = new AbortController();
        const request = session[method]("/tickets", { x: 1 }, { signal: controller.signal });
        while (!resolveWrite) await new Promise((resolve) => setTimeout(resolve, 0));
        expect(apiCalls()).toHaveLength(1);

        controller.abort();
        resolveWrite();
        await expect(request).resolves.toMatchObject({ data: { ok: true } });
      }
    );

    it("abort during minute-reset wait rejects with AbortError", async () => {
      apiHandler = () =>
        jsonResponse({}, 200, {
          date: NOW.toUTCString(),
          "x-ratelimit-remaining-minute": "0",
          "x-ratelimit-reset-minute": new Date(NOW.getTime() + 30_000).toUTCString()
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
      expect(apiCalls()).toHaveLength(1);
      expect(jest.getTimerCount()).toBe(0);
    });

    it("abort during the retry backoff rejects with AbortError", async () => {
      apiHandler = () => jsonResponse({}, 503);
      const session = createSession({ retryBaseDelay: 10_000 });
      const controller = new AbortController();

      const request = session.get("/a", {}, { signal: controller.signal });
      const assertion = expect(request).rejects.toMatchObject({ name: "AbortError" });
      await jest.advanceTimersByTimeAsync(100);
      controller.abort();
      await assertion;

      await jest.advanceTimersByTimeAsync(60_000);
      expect(apiCalls()).toHaveLength(1);
    });

    it("fetch receives a linked abort signal for GET but not caller abort for writes", async () => {
      const session = createSession();
      const getController = new AbortController();
      const postController = new AbortController();
      let getSignal: AbortSignal | null | undefined;
      let postSignal: AbortSignal | null | undefined;
      apiHandler = (url, init) => {
        if (url.includes("/v2/a")) getSignal = init?.signal;
        if (url.includes("/v2/b")) postSignal = init?.signal;
        return jsonResponse();
      };

      await session.get("/a", { p: 1 }, { signal: getController.signal });
      await session.post("/b", { x: 1 }, { signal: postController.signal });

      getController.abort();
      postController.abort();
      expect(getSignal?.aborted).toBe(true);
      expect(postSignal?.aborted).toBe(false);
    });

    it("an aborted fetch request is not retried", async () => {
      const controller = new AbortController();
      apiHandler = () => {
        controller.abort();
        const err = new Error("Aborted");
        err.name = "AbortError";
        return Promise.reject(err);
      };
      const session = createSession();

      await expect(session.get("/a", {}, { signal: controller.signal })).rejects.toMatchObject({
        name: "AbortError"
      });
      expect(apiCalls()).toHaveLength(1);
    });

    it("cached load is not aborted by one waiter", async () => {
      let resolveLoad!: () => void;
      apiHandler = () =>
        new Promise<Response>((resolve) => {
          resolveLoad = () => resolve(jsonResponse({ ok: true }));
        });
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

      expect(apiCalls()).toHaveLength(1);
      resolveLoad();
      await expect(b).resolves.toEqual({ status: 200, data: { ok: true } });

      const cached = await session.get("/systems", {}, ttl);
      expect(cached.data).toEqual({ ok: true });
      expect(apiCalls()).toHaveLength(1);
    });

    it("removes the abort listeners when waits finish", async () => {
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

    it("abort during pending authentication rejects immediately without blocking other callers", async () => {
      jest.useRealTimers();
      let resolveLogin!: () => void;
      loginHandler = () =>
        new Promise<Response>((resolve) => {
          resolveLogin = () => resolve(jsonResponse({ access_token: "token-1", expires_in: 3600 }));
        });
      apiHandler = () => jsonResponse({ ok: true });
      const session = createSession({ minInterval: 0 });
      const controller = new AbortController();

      const first = session.get("/a", {}, { signal: controller.signal });
      const second = session.get("/b");

      controller.abort();
      await expect(first).rejects.toMatchObject({ name: "AbortError" });

      resolveLogin();
      await expect(second).resolves.toEqual({ status: 200, data: { ok: true } });
      expect(loginCalls()).toHaveLength(1);
    });

    it("cancelled queued requests do not reserve ghost throttle slots", async () => {
      const dispatchTimes: number[] = [];
      apiHandler = () => {
        dispatchTimes.push(Date.now());
        return jsonResponse({ ok: true });
      };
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
      apiHandler = () =>
        jsonResponse({}, 200, {
          "x-ratelimit-remaining-minute": "0",
          "x-ratelimit-reset-minute": resetIn(30_000)
        });
      const session = createSession();

      const first = session.get("/a");
      await jest.advanceTimersByTimeAsync(0);
      await first;
      const second = session.get("/b");

      await jest.advanceTimersByTimeAsync(29_999);
      expect(apiCalls()).toHaveLength(1);

      await jest.advanceTimersByTimeAsync(1);
      expect(apiCalls()).toHaveLength(2);
      await second;
    });

    it("callers already queued also wait for the reset", async () => {
      apiHandler = () =>
        jsonResponse({}, 200, {
          "x-ratelimit-remaining-minute": "0",
          "x-ratelimit-reset-minute": resetIn(30_000)
        });
      const session = createSession({ minInterval: 100 });

      const all = Promise.all([session.get("/a"), session.get("/b")]);

      await jest.advanceTimersByTimeAsync(29_999);
      expect(apiCalls()).toHaveLength(1);

      await jest.advanceTimersByTimeAsync(1);
      expect(apiCalls()).toHaveLength(2);
      await all;
    });

    it("remaining minute above 0 does not delay", async () => {
      apiHandler = () =>
        jsonResponse({}, 200, {
          "x-ratelimit-remaining-minute": "4",
          "x-ratelimit-reset-minute": resetIn(30_000)
        });
      const session = createSession();

      const both = Promise.all([session.get("/a"), session.get("/b")]);
      await jest.advanceTimersByTimeAsync(0);

      expect(apiCalls()).toHaveLength(2);
      await both;
    });

    it("the minute wait is capped at 65 seconds", async () => {
      apiHandler = () =>
        jsonResponse({}, 200, {
          "x-ratelimit-remaining-minute": "0",
          "x-ratelimit-reset-minute": resetIn(3_600_000)
        });
      const session = createSession();

      const first = session.get("/a");
      await jest.advanceTimersByTimeAsync(0);
      await first;
      const second = session.get("/b");

      await jest.advanceTimersByTimeAsync(64_999);
      expect(apiCalls()).toHaveLength(1);

      await jest.advanceTimersByTimeAsync(1);
      expect(apiCalls()).toHaveLength(2);
      await second;
    });

    it("429 with remaining day 0 throws QuotaExhaustedError without retry", async () => {
      const resetDay = "Fri, 26 Feb 2016 10:31:31 GMT";
      apiHandler = () =>
        jsonResponse({}, 429, {
          "x-ratelimit-remaining-day": "0",
          "x-ratelimit-reset-day": resetDay
        });
      const session = createSession();

      const request = session.get("/a");
      const assertion = expect(request).rejects.toBeInstanceOf(QuotaExhaustedError);
      await jest.advanceTimersByTimeAsync(0);
      await assertion;

      await expect(request).rejects.toMatchObject({ resetAt: resetDay });
      expect(apiCalls()).toHaveLength(1);
    });

    describe("daily quota state", () => {
      const DAY_RESET = "Fri, 26 Feb 2016 10:31:31 GMT";
      const quotaResponse = (extra: Record<string, string> = {}) =>
        jsonResponse({}, 429, {
          "x-ratelimit-remaining-day": "0",
          "x-ratelimit-reset-day": DAY_RESET,
          ...extra
        });

      it("rejects later requests without a request until the day reset", async () => {
        let count = 0;
        apiHandler = () => (++count === 1 ? quotaResponse() : jsonResponse());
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
        expect(apiCalls()).toHaveLength(1);
      });

      it("lets requests through again after the reset time", async () => {
        let count = 0;
        apiHandler = () => (++count === 1 ? quotaResponse() : jsonResponse({ ok: true }));
        const session = createSession();

        const first = session.get("/a");
        const assertion = expect(first).rejects.toBeInstanceOf(QuotaExhaustedError);
        await jest.advanceTimersByTimeAsync(0);
        await assertion;

        const resetMs = Date.parse(DAY_RESET) - NOW.getTime();
        await jest.advanceTimersByTimeAsync(resetMs - 1);
        await expect(session.get("/b")).rejects.toBeInstanceOf(QuotaExhaustedError);
        expect(apiCalls()).toHaveLength(1);

        await jest.advanceTimersByTimeAsync(1);
        await expect(session.get("/c")).resolves.toMatchObject({ data: { ok: true } });
        expect(apiCalls()).toHaveLength(2);
      });

      it("a 200 with remaining day 0 blocks the next call", async () => {
        apiHandler = () =>
          jsonResponse({}, 200, {
            "x-ratelimit-remaining-day": "0",
            "x-ratelimit-reset-day": DAY_RESET
          });
        const session = createSession();

        await expect(session.get("/a")).resolves.toBeDefined();
        await expect(session.get("/b")).rejects.toMatchObject({ resetAt: DAY_RESET });
        expect(apiCalls()).toHaveLength(1);
      });

      it("blocks for 60 seconds when the reset time is missing", async () => {
        let count = 0;
        apiHandler = () =>
          ++count === 1
            ? jsonResponse({}, 429, { "x-ratelimit-remaining-day": "0" })
            : jsonResponse();
        const session = createSession();

        const first = session.get("/a");
        const assertion = expect(first).rejects.toBeInstanceOf(QuotaExhaustedError);
        await jest.advanceTimersByTimeAsync(0);
        await assertion;

        await jest.advanceTimersByTimeAsync(59_999);
        await expect(session.get("/b")).rejects.toMatchObject({ resetAt: null });
        await jest.advanceTimersByTimeAsync(1);
        await expect(session.get("/c")).resolves.toBeDefined();
        expect(apiCalls()).toHaveLength(2);
      });

      it("quota block never shrinks", async () => {
        let count = 0;
        apiHandler = () =>
          ++count === 1
            ? jsonResponse({}, 200, {
                "x-ratelimit-remaining-day": "0",
                "x-ratelimit-reset-day": new Date(NOW.getTime() + 86_400_000).toUTCString()
              })
            : jsonResponse();
        const session = createSession();

        await session.get("/a");
        const track = session as unknown as {
          trackDailyQuota: (headers: Record<string, string>) => boolean;
        };
        track.trackDailyQuota({ "x-ratelimit-remaining-day": "0" });

        await jest.advanceTimersByTimeAsync(60_001);
        await expect(session.get("/b")).rejects.toBeInstanceOf(QuotaExhaustedError);
        await jest.advanceTimersByTimeAsync(86_400_000 - 60_001);
        await expect(session.get("/c")).resolves.toBeDefined();
      });

      it("caps the block at 24 hours", async () => {
        let count = 0;
        apiHandler = () =>
          ++count === 1
            ? quotaResponse({ "x-ratelimit-reset-day": "Fri, 26 Feb 2027 10:31:31 GMT" })
            : jsonResponse();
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
        let count = 0;
        apiHandler = () =>
          ++count === 1
            ? quotaResponse({
                date: new Date(serverNow).toUTCString(),
                "x-ratelimit-reset-day": new Date(serverNow + 7_200_000).toUTCString()
              })
            : jsonResponse();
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
      apiHandler = () =>
        jsonResponse({}, 200, {
          date: new Date(serverNow).toUTCString(),
          "x-ratelimit-remaining-minute": "0",
          "x-ratelimit-reset-minute": new Date(serverNow + 30_000).toUTCString()
        });
      const session = createSession();

      const first = session.get("/a");
      await jest.advanceTimersByTimeAsync(0);
      await first;
      const second = session.get("/b");

      await jest.advanceTimersByTimeAsync(29_999);
      expect(apiCalls()).toHaveLength(1);
      await jest.advanceTimersByTimeAsync(1);
      expect(apiCalls()).toHaveLength(2);
      await second;
    });

    it("post 429 with remaining day 0 throws QuotaExhaustedError after one call", async () => {
      apiHandler = () => jsonResponse({}, 429, { "x-ratelimit-remaining-day": "0" });
      const session = createSession();

      const request = session.post("/tickets", {});
      const assertion = expect(request).rejects.toMatchObject({ resetAt: null });
      await jest.advanceTimersByTimeAsync(0);
      await assertion;

      expect(apiCalls()).toHaveLength(1);
    });

    it("repeated 429s with reset headers stop after maxRetries attempts", async () => {
      apiHandler = () =>
        jsonResponse({}, 429, {
          "x-ratelimit-remaining-minute": "0",
          "x-ratelimit-reset-minute": resetIn(10_000),
          "x-ratelimit-remaining-day": "100"
        });
      const session = createSession({ maxRetries: 3 });

      const request = session.get("/a");
      const assertion = expect(request).rejects.toMatchObject({ status: 429 });
      await jest.advanceTimersByTimeAsync(10_000);
      await jest.advanceTimersByTimeAsync(10_000);
      await jest.advanceTimersByTimeAsync(60_000);
      await assertion;

      expect(apiCalls()).toHaveLength(3);
    });

    it("429 waits for minute reset before retry", async () => {
      let count = 0;
      apiHandler = () =>
        ++count === 1
          ? jsonResponse({}, 429, {
              "x-ratelimit-remaining-minute": "0",
              "x-ratelimit-reset-minute": resetIn(10_000),
              "x-ratelimit-remaining-day": "328"
            })
          : jsonResponse({ ok: true });
      const session = createSession();

      const request = session.get("/a");

      await jest.advanceTimersByTimeAsync(9_999);
      expect(apiCalls()).toHaveLength(1);

      await jest.advanceTimersByTimeAsync(1);
      expect(apiCalls()).toHaveLength(2);
      await expect(request).resolves.toMatchObject({ data: { ok: true } });
    });

    it("429 without rate limit headers falls back to backoff", async () => {
      let count = 0;
      apiHandler = () => (++count === 1 ? jsonResponse({}, 429) : jsonResponse({ ok: true }));
      const session = createSession({ retryBaseDelay: 500 });

      const request = session.get("/a");

      await jest.advanceTimersByTimeAsync(0);
      expect(apiCalls()).toHaveLength(1);

      await jest.advanceTimersByTimeAsync(700);
      expect(apiCalls()).toHaveLength(2);
      await request;
    });

    it("429 with a reset-minute in the past falls back to backoff", async () => {
      let count = 0;
      apiHandler = () =>
        ++count === 1
          ? jsonResponse({}, 429, { "x-ratelimit-reset-minute": resetIn(-5_000) })
          : jsonResponse({ ok: true });
      const session = createSession({ retryBaseDelay: 500 });

      const request = session.get("/a");

      await jest.advanceTimersByTimeAsync(0);
      expect(apiCalls()).toHaveLength(1);

      await jest.advanceTimersByTimeAsync(700);
      expect(apiCalls()).toHaveLength(2);
      await request;
    });

    it("post is retried on 429 after the minute reset", async () => {
      let count = 0;
      apiHandler = () =>
        ++count === 1
          ? jsonResponse({}, 429, { "x-ratelimit-reset-minute": resetIn(5_000) })
          : jsonResponse({ id: "T1" });
      const session = createSession();

      const request = session.post("/tickets", {});

      await jest.advanceTimersByTimeAsync(4_999);
      expect(apiCalls()).toHaveLength(1);

      await jest.advanceTimersByTimeAsync(1);
      expect(apiCalls()).toHaveLength(2);
      await request;
    });
  });

  describe("metadata cache", () => {
    const ttl = { cacheTtlMs: 60_000 };

    it("cached get sends one request for two calls", async () => {
      apiHandler = () => jsonResponse({ n: 1 });
      const session = createSession();

      const first = await session.get("/systems", {}, ttl);
      const second = await session.get("/systems", {}, ttl);

      expect(apiCalls()).toHaveLength(1);
      expect(second).toBe(first);
    });

    it("cache stores only status and data", async () => {
      apiHandler = () => jsonResponse({ n: 1 }, 200, { "x-test": "1" });
      const session = createSession();

      const first = await session.get("/systems", {}, ttl);
      const second = await session.get("/systems", {}, ttl);

      expect(first).toEqual({ status: 200, data: { n: 1 } });
      expect(first).not.toHaveProperty("headers");
      expect(second).toBe(first);
      expect(apiCalls()).toHaveLength(1);
    });

    it("cache false sends every request", async () => {
      const session = createSession({ cache: false });

      await session.get("/systems", {}, ttl);
      await session.get("/systems", {}, ttl);

      expect(apiCalls()).toHaveLength(2);
    });

    it("different params use different cache entries", async () => {
      const session = createSession();

      await session.get("/systems", { a: 1 }, ttl);
      await session.get("/systems", { a: 2 }, ttl);
      await session.get("/systems", { a: 1 }, ttl);

      expect(apiCalls()).toHaveLength(2);
    });

    it("param order and undefined values do not change the cache key", async () => {
      const session = createSession();

      await session.get("/systems", { a: 1, b: 2, c: undefined }, ttl);
      await session.get("/systems", { b: 2, a: 1 }, ttl);

      expect(apiCalls()).toHaveLength(1);
    });

    it("get without cacheTtlMs is never cached", async () => {
      const session = createSession();

      await session.get("/systems");
      await session.get("/systems");

      expect(apiCalls()).toHaveLength(2);
    });

    it("reloads after the ttl elapsed", async () => {
      jest.useFakeTimers();
      try {
        const session = createSession();

        await session.get("/systems", {}, ttl);
        await jest.advanceTimersByTimeAsync(60_000);
        await session.get("/systems", {}, ttl);

        expect(apiCalls()).toHaveLength(2);
      } finally {
        jest.useRealTimers();
      }
    });

    it("a failed request is not cached", async () => {
      let count = 0;
      apiHandler = () => (++count === 1 ? jsonResponse({}, 404) : jsonResponse({ ok: true }));
      const session = createSession();

      await expect(session.get("/systems/X", {}, ttl)).rejects.toBeDefined();
      const result = await session.get("/systems/X", {}, ttl);

      expect(result.data).toEqual({ ok: true });
      expect(apiCalls()).toHaveLength(2);
    });
  });
});

describe("isResponseTooLarge", () => {
  it("detects HttpError with responseTooLarge", () => {
    expect(isResponseTooLarge(new HttpError("too large", { responseTooLarge: true }))).toBe(true);
  });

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
