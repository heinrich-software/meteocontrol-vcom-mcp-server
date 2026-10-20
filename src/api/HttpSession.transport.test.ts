import axios, { AxiosError, AxiosInstance, AxiosResponse, InternalAxiosRequestConfig } from "axios";
import http from "node:http";
import { AddressInfo } from "node:net";
import { HttpSession, QuotaExhaustedError } from "./HttpSession";

const originalAdapter = axios.defaults.adapter;
const config = {
  username: "fixture-user",
  password: "fixture-password",
  minInterval: 0,
  maxRetries: 1
};
type SessionInternals = { client: AxiosInstance };
const clientOf = (session: HttpSession) => (session as unknown as SessionInternals).client;

function response(
  request: InternalAxiosRequestConfig,
  data: unknown = {},
  headers = {}
): AxiosResponse {
  return { status: 200, statusText: "OK", headers, config: request, data };
}

describe("HttpSession real Axios transport boundary", () => {
  afterEach(() => {
    axios.defaults.adapter = originalAdapter;
  });

  it("does not send a POST or PATCH aborted while authentication is pending", async () => {
    for (const method of ["post", "patch"] as const) {
      let releaseLogin!: (value: { data: { access_token: string } }) => void;
      let loginStarted!: () => void;
      const started = new Promise<void>((resolve) => (loginStarted = resolve));
      axios.defaults.adapter = async (request) => {
        loginStarted();
        return new Promise(
          (resolve) =>
            (releaseLogin = () => resolve(response(request, { access_token: "fixture-token" })))
        );
      };
      const session = new HttpSession("fixture-key", config);
      let sent = 0;
      clientOf(session).defaults.adapter = async (request) => {
        sent++;
        return response(request);
      };
      const controller = new AbortController();
      const pending = session[method]("/tickets", {}, { signal: controller.signal });
      await started;
      controller.abort();
      releaseLogin({ data: { access_token: "fixture-token" } });
      await expect(pending).rejects.toMatchObject({ name: "AbortError" });
      expect(sent).toBe(0);
    }
  });

  it("keeps a sent write alive after the caller aborts", async () => {
    axios.defaults.adapter = async (request) =>
      response(request, { access_token: "fixture-token" });
    const session = new HttpSession("fixture-key", config);
    let finish!: (value: AxiosResponse) => void;
    clientOf(session).defaults.adapter = async (request) =>
      new Promise((resolve) => (finish = () => resolve(response(request, { id: "T1" }))));
    const controller = new AbortController();
    const pending = session.post("/tickets", {}, { signal: controller.signal });
    while (!finish) await new Promise((resolve) => setTimeout(resolve, 0));
    controller.abort();
    finish(response({} as InternalAxiosRequestConfig, { id: "T1" }));
    await expect(pending).resolves.toMatchObject({ data: { id: "T1" } });
  });

  it.each(["post", "patch"] as const)(
    "blocks a %s cancelled at the final adapter boundary",
    async (method) => {
      const hits: string[] = [];
      const server = http.createServer((request, response_) => {
        hits.push(request.method ?? "");
        response_.end("{}");
      });
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      const session = new HttpSession("fixture-key", config);
      const client = clientOf(session);
      const controller = new AbortController();
      controller.abort();
      const adapter = axios.getAdapter(client.defaults.adapter);
      const request = {
        ...client.defaults,
        url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/tickets`,
        method,
        headers: new axios.AxiosHeaders(),
        _dispatchSignal: controller.signal
      } as unknown as InternalAxiosRequestConfig & { _dispatchSignal: AbortSignal };
      try {
        await expect(adapter(request)).rejects.toMatchObject({ name: "AbortError" });
        expect(hits).toEqual([]);
      } finally {
        await new Promise<void>((resolve, reject) =>
          server.close((error) => (error ? reject(error) : resolve()))
        );
      }
    }
  );

  it.each(["post", "patch"] as const)(
    "does not pass cancellation to the real HTTP adapter after a %s starts",
    async (method) => {
      let received!: () => void;
      const started = new Promise<void>((resolve) => (received = resolve));
      const server = http.createServer((_request, response_) => {
        received();
        setTimeout(() => response_.end(JSON.stringify({ id: "T1" })), 30);
      });
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      let adapterSignal: AbortSignal | undefined;
      axios.defaults.adapter = (request) => {
        if (request.url?.endsWith("/login")) {
          return Promise.resolve(response(request, { access_token: "fixture-token" }));
        }
        adapterSignal = request.signal as AbortSignal | undefined;
        return axios.getAdapter("http")({
          ...request,
          url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/tickets`,
          proxy: false
        });
      };
      const session = new HttpSession("fixture-key", config);
      const controller = new AbortController();
      try {
        const pending = session[method]("/tickets", {}, { signal: controller.signal });
        await started;
        expect(adapterSignal).toBeUndefined();
        controller.abort();
        await expect(pending).resolves.toMatchObject({ data: { id: "T1" } });
      } finally {
        await new Promise<void>((resolve, reject) =>
          server.close((error) => (error ? reject(error) : resolve()))
        );
      }
    }
  );

  it.each([429, 503])("keeps OAuth %i out of API retry and quota state", async (status) => {
    let tokenCalls = 0;
    let apiCalls = 0;
    axios.defaults.adapter = async (request) => {
      tokenCalls++;
      const error = new AxiosError(`OAuth ${status}`, "ERR_BAD_RESPONSE", request);
      error.response = {
        status,
        statusText: "OAuth failure",
        config: request,
        data: {},
        headers: {
          date: new Date().toUTCString(),
          "x-ratelimit-remaining-day": "0",
          "x-ratelimit-reset-day": new Date(Date.now() + 3_600_000).toUTCString()
        }
      };
      throw error;
    };
    const session = new HttpSession("fixture-key", { ...config, maxRetries: 3 });
    const state = session as unknown as {
      quotaExhaustedUntil: number;
      oauthQuotaExhaustedUntil: number;
    };
    clientOf(session).defaults.adapter = async (request) => {
      apiCalls++;
      return response(request);
    };
    await expect(session.get("/systems")).rejects.toMatchObject({
      name: "OAuthRequestError",
      message: "MeteoControl OAuth request failed."
    });
    expect(tokenCalls).toBe(1);
    expect(apiCalls).toBe(0);
    expect(state.quotaExhaustedUntil).toBe(0);
    expect(state.oauthQuotaExhaustedUntil).toBeGreaterThan(Date.now());
  });

  it("keeps OAuth reauthentication failures out of API quota and retry state", async () => {
    let tokenCalls = 0;
    let apiCalls = 0;
    axios.defaults.adapter = async (request) => {
      tokenCalls++;
      if (tokenCalls === 1) return response(request, { access_token: "fixture-token" });
      const error = new AxiosError("reauth failed", "ERR_BAD_RESPONSE", request);
      error.response = {
        status: 503,
        statusText: "Unavailable",
        config: request,
        data: {},
        headers: {
          date: new Date().toUTCString(),
          "x-ratelimit-remaining-day": "0",
          "x-ratelimit-reset-day": new Date(Date.now() + 3_600_000).toUTCString()
        }
      };
      throw error;
    };
    const session = new HttpSession("fixture-key", { ...config, maxRetries: 3 });
    const state = session as unknown as {
      quotaExhaustedUntil: number;
      oauthQuotaExhaustedUntil: number;
    };
    clientOf(session).defaults.adapter = async (request) => {
      apiCalls++;
      const error = new AxiosError("unauthorized", "ERR_BAD_REQUEST", request);
      error.response = {
        status: 401,
        statusText: "Unauthorized",
        config: request,
        data: {},
        headers: {}
      };
      throw error;
    };
    await expect(session.get("/systems")).rejects.toMatchObject({ name: "OAuthRequestError" });
    expect(tokenCalls).toBe(2);
    expect(apiCalls).toBe(1);
    expect(state.quotaExhaustedUntil).toBe(0);
    expect(state.oauthQuotaExhaustedUntil).toBeGreaterThan(Date.now());
  });

  it("does not replay a write aborted while 401 reauthentication is pending", async () => {
    let tokenCalls = 0;
    let releaseReauth!: (value: AxiosResponse) => void;
    let reauthStarted!: () => void;
    const started = new Promise<void>((resolve) => (reauthStarted = resolve));
    axios.defaults.adapter = async (request) => {
      tokenCalls++;
      if (tokenCalls === 1) return response(request, { access_token: "first-token" });
      reauthStarted();
      return new Promise((resolve) => (releaseReauth = resolve));
    };
    const session = new HttpSession("fixture-key", config);
    let writes = 0;
    clientOf(session).defaults.adapter = async (request) => {
      writes++;
      const err = new AxiosError("unauthorized", "ERR_BAD_REQUEST", request);
      err.response = {
        status: 401,
        statusText: "Unauthorized",
        config: request,
        data: {},
        headers: {}
      };
      throw err;
    };
    const controller = new AbortController();
    const pending = session.post("/tickets", {}, { signal: controller.signal });
    await started;
    controller.abort();
    releaseReauth(response({} as InternalAxiosRequestConfig, { access_token: "second-token" }));
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(writes).toBe(1);
  });

  it.each(["post", "patch"] as const)(
    "does not send a real %s again after abort during 401 reauthentication",
    async (method) => {
      let tokenCalls = 0;
      let releaseReauth!: () => void;
      let reauthStarted!: () => void;
      const reauthStartedPromise = new Promise<void>((resolve) => (reauthStarted = resolve));
      const hits: string[] = [];
      const server = http.createServer((request, response_) => {
        hits.push(request.method ?? "");
        if (hits.length === 1) {
          response_.writeHead(401);
          response_.end("{}");
          return;
        }
        response_.end("{}");
      });
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      const serverUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/tickets`;
      axios.defaults.adapter = async (request) => {
        if (request.url?.endsWith("/login")) {
          tokenCalls++;
          if (tokenCalls === 1) return response(request, { access_token: "first-token" });
          reauthStarted();
          return new Promise((resolve) => {
            releaseReauth = () => resolve(response(request, { access_token: "second-token" }));
          });
        }
        const adapter = axios.getAdapter("http");
        return adapter({ ...request, url: serverUrl, baseURL: undefined, proxy: false });
      };

      const session = new HttpSession("fixture-key", config);
      const controller = new AbortController();
      try {
        const pending = session[method]("/tickets", {}, { signal: controller.signal });
        await reauthStartedPromise;
        controller.abort();
        releaseReauth();
        await expect(pending).rejects.toMatchObject({ name: "AbortError" });
        expect(tokenCalls).toBe(2);
        expect(hits).toEqual([method.toUpperCase()]);
      } finally {
        await new Promise<void>((resolve, reject) =>
          server.close((error) => (error ? reject(error) : resolve()))
        );
      }
    }
  );

  it("spaces actual dispatches after a shared delayed login", async () => {
    let loginCalls = 0;
    let releaseLogin!: () => void;
    let loginStarted!: () => void;
    const started = new Promise<void>((resolve) => (loginStarted = resolve));
    axios.defaults.adapter = async (request) => {
      loginCalls++;
      loginStarted();
      return new Promise(
        (resolve) =>
          (releaseLogin = () => resolve(response(request, { access_token: "fixture-token" })))
      );
    };
    const session = new HttpSession("fixture-key", { ...config, minInterval: 50 });
    const times: number[] = [];
    clientOf(session).defaults.adapter = async (request) => {
      times.push(Date.now());
      return response(request);
    };
    const requests = Promise.all([session.get("/a"), session.get("/b"), session.get("/c")]);
    await started;
    await new Promise((resolve) => setTimeout(resolve, 120));
    releaseLogin();
    await requests;
    expect(times).toHaveLength(3);
    expect(loginCalls).toBe(1);
    expect(times[1] - times[0]).toBeGreaterThanOrEqual(40);
    expect(times[2] - times[1]).toBeGreaterThanOrEqual(40);
  });

  it("blocks a 401 replay and later requests when that response exhausts the API day quota", async () => {
    axios.defaults.adapter = async (request) =>
      response(request, { access_token: "fixture-token" });
    const session = new HttpSession("fixture-key", config);
    let calls = 0;
    clientOf(session).defaults.adapter = async (request) => {
      calls++;
      const err = new AxiosError("unauthorized", "ERR_BAD_REQUEST", request);
      err.response = {
        status: 401,
        statusText: "Unauthorized",
        config: request,
        data: {},
        headers: {
          date: new Date().toUTCString(),
          "x-ratelimit-remaining-day": "0",
          "x-ratelimit-reset-day": new Date(Date.now() + 3_600_000).toUTCString()
        }
      };
      throw err;
    };
    await expect(session.get("/first")).rejects.toBeInstanceOf(QuotaExhaustedError);
    await expect(session.get("/second")).rejects.toBeInstanceOf(QuotaExhaustedError);
    expect(calls).toBe(1);
  });

  it("waits for the minute reset reported by a 401 before replay", async () => {
    axios.defaults.adapter = async (request) =>
      response(request, { access_token: "fixture-token" });
    const session = new HttpSession("fixture-key", config);
    const times: number[] = [];
    clientOf(session).defaults.adapter = async (request) => {
      times.push(Date.now());
      if (times.length === 1) {
        const err = new AxiosError("unauthorized", "ERR_BAD_REQUEST", request);
        err.response = {
          status: 401,
          statusText: "Unauthorized",
          config: request,
          data: {},
          headers: {
            date: new Date().toUTCString(),
            "x-ratelimit-remaining-minute": "0",
            "x-ratelimit-reset-minute": new Date(Date.now() + 1800).toUTCString()
          }
        };
        throw err;
      }
      return response(request);
    };
    await expect(session.get("/systems")).resolves.toMatchObject({ status: 200 });
    expect(times).toHaveLength(2);
    expect(times[1] - times[0]).toBeGreaterThanOrEqual(700);
  });

  it("keeps OAuth quota blocks separate from API quota state", async () => {
    let tokenCalls = 0;
    axios.defaults.adapter = async (request) => {
      tokenCalls++;
      return response(
        request,
        { access_token: "fixture-token" },
        {
          date: new Date().toUTCString(),
          "x-ratelimit-remaining-day": "0",
          "x-ratelimit-reset-day": new Date(Date.now() + 3_600_000).toUTCString()
        }
      );
    };
    const session = new HttpSession("fixture-key", config);
    const quotas = session as unknown as {
      quotaExhaustedUntil: number;
      oauthQuotaExhaustedUntil: number;
    };
    let apiCalls = 0;
    clientOf(session).defaults.adapter = async (request) => {
      apiCalls++;
      const err = new AxiosError("unauthorized", "ERR_BAD_REQUEST", request);
      err.response = {
        status: 401,
        statusText: "Unauthorized",
        config: request,
        data: {},
        headers: {}
      };
      throw err;
    };
    await expect(session.get("/systems")).rejects.toThrow("OAuth token quota exhausted");
    expect(tokenCalls).toBe(1);
    expect(apiCalls).toBe(1);
    expect(quotas.quotaExhaustedUntil).toBe(0);
    expect(quotas.oauthQuotaExhaustedUntil).toBeGreaterThan(Date.now());
  });

  it("uses real HTTP adapter limits and refuses redirects for OAuth and API requests", async () => {
    const targetHits: string[] = [];
    const target = http.createServer((request, response_) => {
      targetHits.push(request.url ?? "");
      response_.end(JSON.stringify({ access_token: "redirected" }));
    });
    const sourceHits: string[] = [];
    const source = http.createServer((request, response_) => {
      sourceHits.push(request.url ?? "");
      if (request.url === "/large") {
        response_.setHeader("content-type", "application/json");
        response_.end(JSON.stringify({ access_token: "x".repeat(2048) }));
        return;
      }
      response_.writeHead(307, {
        location: `http://127.0.0.1:${(target.address() as AddressInfo).port}/collect`
      });
      response_.end();
    });
    await new Promise<void>((resolve) => target.listen(0, "127.0.0.1", resolve));
    await new Promise<void>((resolve) => source.listen(0, "127.0.0.1", resolve));
    const adapter = axios.getAdapter("http");
    const sourceUrl = `http://127.0.0.1:${(source.address() as AddressInfo).port}`;
    try {
      axios.defaults.adapter = (request) =>
        adapter({ ...request, url: `${sourceUrl}/large`, proxy: false });
      const oversized = new HttpSession("fixture-key", { ...config, maxResponseBytes: 1024 });
      const fetchToken = (
        oversized as unknown as { requestToken: (grant: Record<string, string>) => Promise<void> }
      ).requestToken;
      await expect(fetchToken.call(oversized, { grant_type: "password" })).rejects.toMatchObject({
        name: "OAuthRequestError",
        message: "MeteoControl OAuth request failed."
      });

      axios.defaults.adapter = (request) =>
        adapter({ ...request, url: `${sourceUrl}/login`, proxy: false });
      const redirectedOAuth = new HttpSession("fixture-key", config);
      const redirectToken = (
        redirectedOAuth as unknown as {
          requestToken: (grant: Record<string, string>) => Promise<void>;
        }
      ).requestToken;
      await expect(
        redirectToken.call(redirectedOAuth, { grant_type: "password" })
      ).rejects.toMatchObject({
        name: "OAuthRequestError",
        originalCause: { response: { status: 307 } }
      });

      const redirectedApi = new HttpSession("fixture-key", config);
      clientOf(redirectedApi).defaults.baseURL = sourceUrl;
      axios.defaults.adapter = async (request) =>
        response(request, { access_token: "fixture-token" });
      clientOf(redirectedApi).defaults.adapter = (request) =>
        adapter({ ...request, url: `${sourceUrl}/api-redirect`, proxy: false });
      await expect(redirectedApi.get("/api-redirect")).rejects.toMatchObject({
        response: { status: 307 }
      });
    } finally {
      await new Promise<void>((resolve, reject) =>
        source.close((error) => (error ? reject(error) : resolve()))
      );
      await new Promise<void>((resolve, reject) =>
        target.close((error) => (error ? reject(error) : resolve()))
      );
    }
    expect(sourceHits).toContain("/api-redirect");
    expect(targetHits).toEqual([]);
  });
});
