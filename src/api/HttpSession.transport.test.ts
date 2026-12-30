import http from "node:http";
import { AddressInfo } from "node:net";
import { BASE_URL, HttpError, HttpSession, QuotaExhaustedError } from "./HttpSession";

const realFetch = globalThis.fetch;

const config = {
  username: "fixture-user",
  password: "fixture-password",
  minInterval: 0,
  maxRetries: 1
};

function jsonResponse(data: unknown = {}, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json", ...headers }
  });
}

function urlOf(input: Parameters<typeof fetch>[0]): string {
  return typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
}

describe("HttpSession real fetch transport boundary", () => {
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it("does not send a POST or PATCH aborted while authentication is pending", async () => {
    for (const method of ["post", "patch"] as const) {
      let releaseLogin!: () => void;
      let loginStarted!: () => void;
      const started = new Promise<void>((resolve) => (loginStarted = resolve));
      let sent = 0;

      globalThis.fetch = (async (input) => {
        if (urlOf(input) === `${BASE_URL}/login`) {
          loginStarted();
          return new Promise<Response>((resolve) => {
            releaseLogin = () => resolve(jsonResponse({ access_token: "fixture-token" }));
          });
        }
        sent++;
        return jsonResponse();
      }) as typeof fetch;

      const session = new HttpSession("fixture-key", config);
      const controller = new AbortController();
      const pending = session[method]("/tickets", {}, { signal: controller.signal });
      await started;
      controller.abort();
      releaseLogin();
      await expect(pending).rejects.toMatchObject({ name: "AbortError" });
      expect(sent).toBe(0);
    }
  });

  it("keeps a sent write alive after the caller aborts", async () => {
    let finish!: () => void;
    globalThis.fetch = (async (input) => {
      if (urlOf(input) === `${BASE_URL}/login`) {
        return jsonResponse({ access_token: "fixture-token" });
      }
      return new Promise<Response>((resolve) => {
        finish = () => resolve(jsonResponse({ id: "T1" }));
      });
    }) as typeof fetch;

    const session = new HttpSession("fixture-key", config);
    const controller = new AbortController();
    const pending = session.post("/tickets", {}, { signal: controller.signal });
    while (!finish) await new Promise((resolve) => setTimeout(resolve, 0));
    controller.abort();
    finish();
    await expect(pending).resolves.toMatchObject({ data: { id: "T1" } });
  });

  it.each(["post", "patch"] as const)(
    "blocks a %s cancelled at the final transport boundary",
    async (method) => {
      const hits: string[] = [];
      const server = http.createServer((request, response_) => {
        hits.push(request.method ?? "");
        response_.end("{}");
      });
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      const serverUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

      globalThis.fetch = ((input, init) => {
        const url = urlOf(input);
        if (url === `${BASE_URL}/login`) {
          return Promise.resolve(jsonResponse({ access_token: "fixture-token" }));
        }
        return realFetch(url.replace(BASE_URL, serverUrl), init);
      }) as typeof fetch;

      const session = new HttpSession("fixture-key", config);
      const controller = new AbortController();
      controller.abort();
      try {
        await expect(
          session[method]("/tickets", {}, { signal: controller.signal })
        ).rejects.toMatchObject({ name: "AbortError" });
        expect(hits).toEqual([]);
      } finally {
        await new Promise<void>((resolve, reject) =>
          server.close((error) => (error ? reject(error) : resolve()))
        );
      }
    }
  );

  it.each(["post", "patch"] as const)(
    "does not pass caller cancellation to real fetch after a %s starts",
    async (method) => {
      let received!: () => void;
      const started = new Promise<void>((resolve) => (received = resolve));
      const server = http.createServer((_request, response_) => {
        received();
        setTimeout(() => response_.end(JSON.stringify({ id: "T1" })), 30);
      });
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      const serverUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

      let passedSignal: AbortSignal | null | undefined;
      globalThis.fetch = ((input, init) => {
        const url = urlOf(input);
        if (url === `${BASE_URL}/login`) {
          return Promise.resolve(jsonResponse({ access_token: "fixture-token" }));
        }
        passedSignal = init?.signal;
        return realFetch(url.replace(BASE_URL, serverUrl), init);
      }) as typeof fetch;

      const session = new HttpSession("fixture-key", config);
      const controller = new AbortController();
      try {
        const pending = session[method]("/tickets", {}, { signal: controller.signal });
        await started;
        controller.abort();
        expect(passedSignal?.aborted).toBe(false);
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
    globalThis.fetch = (async (input) => {
      if (urlOf(input) === `${BASE_URL}/login`) {
        tokenCalls++;
        return jsonResponse({}, status, {
          date: new Date().toUTCString(),
          "x-ratelimit-remaining-day": "0",
          "x-ratelimit-reset-day": new Date(Date.now() + 3_600_000).toUTCString()
        });
      }
      apiCalls++;
      return jsonResponse();
    }) as typeof fetch;

    const session = new HttpSession("fixture-key", { ...config, maxRetries: 3 });
    const state = session as unknown as {
      quotaExhaustedUntil: number;
      oauthQuotaExhaustedUntil: number;
    };
    await expect(session.get("/systems")).rejects.toMatchObject({
      name: "OAuthRequestError",
      message: "MeteoControl OAuth request failed.",
      status
    });
    expect(tokenCalls).toBe(1);
    expect(apiCalls).toBe(0);
    expect(state.quotaExhaustedUntil).toBe(0);
    expect(state.oauthQuotaExhaustedUntil).toBeGreaterThan(Date.now());
  });

  it("keeps OAuth reauthentication failures out of API quota and retry state", async () => {
    let tokenCalls = 0;
    let apiCalls = 0;
    globalThis.fetch = (async (input) => {
      if (urlOf(input) === `${BASE_URL}/login`) {
        tokenCalls++;
        if (tokenCalls === 1) return jsonResponse({ access_token: "fixture-token" });
        return jsonResponse({}, 503, {
          date: new Date().toUTCString(),
          "x-ratelimit-remaining-day": "0",
          "x-ratelimit-reset-day": new Date(Date.now() + 3_600_000).toUTCString()
        });
      }
      apiCalls++;
      return jsonResponse({}, 401);
    }) as typeof fetch;

    const session = new HttpSession("fixture-key", { ...config, maxRetries: 3 });
    const state = session as unknown as {
      quotaExhaustedUntil: number;
      oauthQuotaExhaustedUntil: number;
    };
    await expect(session.get("/systems")).rejects.toMatchObject({ name: "OAuthRequestError" });
    expect(tokenCalls).toBe(2);
    expect(apiCalls).toBe(1);
    expect(state.quotaExhaustedUntil).toBe(0);
    expect(state.oauthQuotaExhaustedUntil).toBeGreaterThan(Date.now());
  });

  it("does not replay a write aborted while 401 reauthentication is pending", async () => {
    let tokenCalls = 0;
    let releaseReauth!: () => void;
    let reauthStarted!: () => void;
    const started = new Promise<void>((resolve) => (reauthStarted = resolve));
    let writes = 0;

    globalThis.fetch = (async (input) => {
      if (urlOf(input) === `${BASE_URL}/login`) {
        tokenCalls++;
        if (tokenCalls === 1) return jsonResponse({ access_token: "first-token" });
        reauthStarted();
        return new Promise<Response>((resolve) => {
          releaseReauth = () => resolve(jsonResponse({ access_token: "second-token" }));
        });
      }
      writes++;
      return jsonResponse({}, 401);
    }) as typeof fetch;

    const session = new HttpSession("fixture-key", config);
    const controller = new AbortController();
    const pending = session.post("/tickets", {}, { signal: controller.signal });
    await started;
    controller.abort();
    releaseReauth();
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
      const serverUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

      globalThis.fetch = (async (input, init) => {
        const url = urlOf(input);
        if (url === `${BASE_URL}/login`) {
          tokenCalls++;
          if (tokenCalls === 1) return jsonResponse({ access_token: "first-token" });
          reauthStarted();
          return new Promise<Response>((resolve) => {
            releaseReauth = () => resolve(jsonResponse({ access_token: "second-token" }));
          });
        }
        return realFetch(url.replace(BASE_URL, serverUrl), init);
      }) as typeof fetch;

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
    const times: number[] = [];

    globalThis.fetch = (async (input) => {
      if (urlOf(input) === `${BASE_URL}/login`) {
        loginCalls++;
        loginStarted();
        return new Promise<Response>((resolve) => {
          releaseLogin = () => resolve(jsonResponse({ access_token: "fixture-token" }));
        });
      }
      times.push(Date.now());
      return jsonResponse();
    }) as typeof fetch;

    const session = new HttpSession("fixture-key", { ...config, minInterval: 50 });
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
    let calls = 0;
    globalThis.fetch = (async (input) => {
      if (urlOf(input) === `${BASE_URL}/login`) {
        return jsonResponse({ access_token: "fixture-token" });
      }
      calls++;
      return jsonResponse({}, 401, {
        date: new Date().toUTCString(),
        "x-ratelimit-remaining-day": "0",
        "x-ratelimit-reset-day": new Date(Date.now() + 3_600_000).toUTCString()
      });
    }) as typeof fetch;

    const session = new HttpSession("fixture-key", config);
    await expect(session.get("/first")).rejects.toBeInstanceOf(QuotaExhaustedError);
    await expect(session.get("/second")).rejects.toBeInstanceOf(QuotaExhaustedError);
    expect(calls).toBe(1);
  });

  it("waits for the minute reset reported by a 401 before replay", async () => {
    const times: number[] = [];
    globalThis.fetch = (async (input) => {
      if (urlOf(input) === `${BASE_URL}/login`) {
        return jsonResponse({ access_token: "fixture-token" });
      }
      times.push(Date.now());
      if (times.length === 1) {
        return jsonResponse({}, 401, {
          date: new Date().toUTCString(),
          "x-ratelimit-remaining-minute": "0",
          "x-ratelimit-reset-minute": new Date(Date.now() + 1800).toUTCString()
        });
      }
      return jsonResponse();
    }) as typeof fetch;

    const session = new HttpSession("fixture-key", config);
    await expect(session.get("/systems")).resolves.toMatchObject({ status: 200 });
    expect(times).toHaveLength(2);
    expect(times[1] - times[0]).toBeGreaterThanOrEqual(700);
  });

  it("keeps OAuth quota blocks separate from API quota state", async () => {
    let tokenCalls = 0;
    let apiCalls = 0;
    globalThis.fetch = (async (input) => {
      if (urlOf(input) === `${BASE_URL}/login`) {
        tokenCalls++;
        return jsonResponse({ access_token: "fixture-token" }, 200, {
          date: new Date().toUTCString(),
          "x-ratelimit-remaining-day": "0",
          "x-ratelimit-reset-day": new Date(Date.now() + 3_600_000).toUTCString()
        });
      }
      apiCalls++;
      return jsonResponse({}, 401);
    }) as typeof fetch;

    const session = new HttpSession("fixture-key", config);
    const quotas = session as unknown as {
      quotaExhaustedUntil: number;
      oauthQuotaExhaustedUntil: number;
    };
    await expect(session.get("/systems")).rejects.toThrow("OAuth token quota exhausted");
    expect(tokenCalls).toBe(1);
    expect(apiCalls).toBe(1);
    expect(quotas.quotaExhaustedUntil).toBe(0);
    expect(quotas.oauthQuotaExhaustedUntil).toBeGreaterThan(Date.now());
  });

  it("enforces real HTTP size limits (including chunked streams) and refuses redirects for OAuth and API requests", async () => {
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
      if (request.url === "/chunked-large") {
        response_.writeHead(200, { "content-type": "application/json" });
        response_.write('{"data":"');
        response_.write("y".repeat(2048));
        response_.end('"}');
        return;
      }
      response_.writeHead(307, {
        location: `http://127.0.0.1:${(target.address() as AddressInfo).port}/collect`
      });
      response_.end();
    });
    await new Promise<void>((resolve) => target.listen(0, "127.0.0.1", resolve));
    await new Promise<void>((resolve) => source.listen(0, "127.0.0.1", resolve));
    const sourceUrl = `http://127.0.0.1:${(source.address() as AddressInfo).port}`;

    try {
      globalThis.fetch = ((input, init) => {
        const url = urlOf(input);
        if (url === `${BASE_URL}/login`) return realFetch(`${sourceUrl}/large`, init);
        return realFetch(url.replace(BASE_URL, sourceUrl), init);
      }) as typeof fetch;
      const oversized = new HttpSession("fixture-key", { ...config, maxResponseBytes: 1024 });
      await expect(oversized.get("/systems")).rejects.toMatchObject({
        name: "OAuthRequestError",
        message: "MeteoControl OAuth request failed."
      });

      globalThis.fetch = ((input, init) => {
        const url = urlOf(input);
        if (url === `${BASE_URL}/login`) {
          return Promise.resolve(jsonResponse({ access_token: "fixture-token" }));
        }
        return realFetch(url.replace(BASE_URL, sourceUrl), init);
      }) as typeof fetch;
      const chunked = new HttpSession("fixture-key", { ...config, maxResponseBytes: 1024 });
      await expect(chunked.get("/chunked-large")).rejects.toMatchObject({
        name: "HttpError",
        responseTooLarge: true
      });

      globalThis.fetch = ((input, init) => {
        const url = urlOf(input);
        if (url === `${BASE_URL}/login`) return realFetch(`${sourceUrl}/login`, init);
        return realFetch(url.replace(BASE_URL, sourceUrl), init);
      }) as typeof fetch;
      const redirectedOAuth = new HttpSession("fixture-key", config);
      await expect(redirectedOAuth.get("/systems")).rejects.toMatchObject({
        name: "OAuthRequestError",
        status: 307
      });

      globalThis.fetch = ((input, init) => {
        const url = urlOf(input);
        if (url === `${BASE_URL}/login`) {
          return Promise.resolve(jsonResponse({ access_token: "fixture-token" }));
        }
        return realFetch(url.replace(BASE_URL, sourceUrl), init);
      }) as typeof fetch;
      const redirectedApi = new HttpSession("fixture-key", config);
      await expect(redirectedApi.get("/api-redirect")).rejects.toThrow(HttpError);
      await expect(redirectedApi.get("/api-redirect")).rejects.toMatchObject({ status: 307 });
    } finally {
      await new Promise<void>((resolve, reject) =>
        source.close((error) => (error ? reject(error) : resolve()))
      );
      await new Promise<void>((resolve, reject) =>
        target.close((error) => (error ? reject(error) : resolve()))
      );
    }
    expect(sourceHits).toContain("/api-redirect");
    expect(sourceHits).toContain("/chunked-large");
    expect(targetHits).toEqual([]);
  });
});
