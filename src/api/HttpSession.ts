import axios, { AxiosError, AxiosInstance, AxiosResponse, InternalAxiosRequestConfig } from "axios";
import { abortableSleep, createAbortError, isAbortError, raceAbort, throwIfAborted } from "./abort";
import {
  MAX_RATE_LIMIT_WAIT_MS,
  QuotaExhaustedError,
  blockedUntil,
  dailyQuotaBlockedUntil,
  parseRateLimit
} from "./rateLimit";
import { TtlCache } from "./TtlCache";
import { ApiResponse, RequestOptions, VcomClientConfig } from "./types";
import { sanitizeErrorCause } from "../utils/logger";

export { QuotaExhaustedError };

export const BASE_URL = "https://api.meteocontrol.de/v2";

/**
 * Public OAuth client documented by meteocontrol. It identifies the API client
 * and is not a user secret.
 * See https://meteocontrol.github.io/vcom-api/ (Login).
 */
export const DEFAULT_OAUTH_CLIENT_ID = "vcom-api";
export const DEFAULT_OAUTH_CLIENT_SECRET = "AYB=~9_f-BvNoLt8+x=3maCq)>/?@Nom";

export const DEFAULT_CONFIG: Required<VcomClientConfig> = {
  timeout: 30000,
  maxRetries: 3,
  retryBaseDelay: 1000,
  retryStatusCodes: [429, 500, 502, 503, 504],
  minInterval: 2000,
  maxResponseBytes: 20_000_000,
  username: "",
  password: "",
  clientId: DEFAULT_OAUTH_CLIENT_ID,
  clientSecret: DEFAULT_OAUTH_CLIENT_SECRET,
  cache: true
};

type RetryableRequestConfig = InternalAxiosRequestConfig & {
  _retry?: boolean;
  _dispatchReady?: boolean;
  /** Local-only signal. Passing it as Axios `signal` would cancel an already-sent write. */
  _dispatchSignal?: AbortSignal;
};
type HttpMethod = "GET" | "POST" | "PATCH";

function extractStatus(error: unknown): number | undefined {
  if (!error || typeof error !== "object") return undefined;
  const status = (error as { response?: { status?: unknown } }).response?.status;
  return typeof status === "number" ? status : undefined;
}

class OAuthRequestError extends Error {
  readonly status?: number;

  constructor(cause: unknown) {
    super("MeteoControl OAuth request failed.", { cause: sanitizeErrorCause(cause) });
    this.name = "OAuthRequestError";
    this.status = extractStatus(cause);
  }
}

const MAX_BACKOFF_MS = 30000;
const BEARER_PREFIX = "Bearer ";
const TOKEN_EXPIRY_MARGIN_MS = 60_000;
const LOGIN_FAILURE_COOLDOWN_MS = 60_000;
const INVALID_CREDENTIALS_MESSAGE = "Invalid MeteoControl username or password.";

/**
 * True if axios aborted because the response exceeded `maxContentLength`.
 * axios reports this as ERR_BAD_RESPONSE without a response object.
 */
export function isResponseTooLarge(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const { code, message, response } = error as {
    code?: unknown;
    message?: unknown;
    response?: unknown;
  };
  if (typeof message === "string" && message.includes("maxContentLength")) return true;
  return code === "ERR_BAD_RESPONSE" && !response;
}

/** Path plus params with sorted keys. Undefined values are dropped like axios does. */
function cacheKey(path: string, params: Record<string, unknown>): string {
  const sorted = Object.keys(params)
    .filter((key) => params[key] !== undefined)
    .sort()
    .map((key) => [key, params[key]]);
  return `${path}?${JSON.stringify(sorted)}`;
}

function isPositiveNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

function isAuthRejection(error: unknown): boolean {
  const status = error instanceof OAuthRequestError ? error.status : extractStatus(error);
  return status === 400 || status === 401;
}

/**
 * Shared HTTP session for all VCOM sub-clients.
 * Owns the axios instance, the access token, the global throttle and the retry policy.
 */
export class HttpSession {
  private readonly client: AxiosInstance;
  private readonly config: Required<VcomClientConfig>;
  private readonly apiKey: string;
  private accessToken: string | null = null;
  private refreshToken: string | null = null;
  private expiresAt: number | null = null;
  private invalidCredentialsAt: number | null = null;
  private loginPromise: Promise<void> | null = null;
  private lastRequestTime: number = Number.NEGATIVE_INFINITY;
  private throttleTail: Promise<void> | null = null;
  private rateLimitedUntil: number = 0;
  private quotaExhaustedUntil: number = 0;
  private quotaResetRaw: string | null = null;
  private oauthRateLimitedUntil = 0;
  private oauthQuotaExhaustedUntil = 0;
  private readonly dispatchedWriteSignals = new WeakSet<AbortSignal>();
  private readonly cache: TtlCache | null;

  constructor(apiKey: string, config: VcomClientConfig = {}) {
    this.apiKey = apiKey;
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.cache = this.config.cache === false ? null : new TtlCache();

    this.client = axios.create({
      baseURL: BASE_URL,
      timeout: this.config.timeout,
      maxContentLength: this.config.maxResponseBytes,
      maxBodyLength: this.config.maxResponseBytes,
      maxRedirects: 0,
      headers: {
        "X-API-KEY": this.apiKey,
        "Content-Type": "application/json",
        Accept: "application/json"
      }
    });

    // Guard local write cancellation at the final synchronous transport boundary.
    // The adapter receives no signal for writes, so an in-flight write can complete.
    if (this.client.defaults) {
      const adapter = axios.getAdapter(this.client.defaults.adapter ?? axios.defaults.adapter);
      this.client.defaults.adapter = (requestConfig) => {
        const dispatchConfig = requestConfig as RetryableRequestConfig;
        const transportConfig = { ...dispatchConfig };
        const method = String(requestConfig.method).toLowerCase();
        const write = method === "post" || method === "patch";
        const localSignal =
          dispatchConfig._dispatchSignal ?? (requestConfig.signal as AbortSignal | undefined);
        if (write) {
          try {
            throwIfAborted(localSignal);
          } catch (error) {
            return Promise.reject(error);
          }
          if (localSignal) this.dispatchedWriteSignals.add(localSignal);
        }
        if (write) transportConfig.signal = undefined;
        return adapter(transportConfig);
      };
    }

    this.client.interceptors.request.use(async (requestConfig) => {
      const dispatchConfig = requestConfig as RetryableRequestConfig;
      const dispatchSignal =
        dispatchConfig._dispatchSignal ?? (requestConfig.signal as AbortSignal | undefined);
      if (!dispatchConfig._dispatchReady || !this.hasUsableToken()) {
        await this.ensureAuthenticated(dispatchSignal);
        await this.throttle(dispatchSignal);
      }
      this.throwIfQuotaBlocked();
      throwIfAborted(dispatchSignal);
      if (requestConfig.signal?.aborted) throw createAbortError();
      if (this.accessToken) {
        requestConfig.headers.Authorization = `${BEARER_PREFIX}${this.accessToken}`;
      }
      return requestConfig;
    });

    this.client.interceptors.response.use(
      (response) => {
        this.trackDailyQuota(response);
        this.trackRateLimit(response, false);
        return response;
      },
      (error: AxiosError) => {
        if (error.response) {
          const quotaExhausted = this.trackDailyQuota(error.response);
          const exceeded = error.response.status === 429;
          this.trackRateLimit(error.response, exceeded);
          if (quotaExhausted && error.response.status === 401) {
            return Promise.reject(new QuotaExhaustedError(this.quotaResetRaw));
          }
        }
        return this.handleResponseError(error);
      }
    );
  }

  async get<T = unknown>(
    path: string,
    params: Record<string, unknown> = {},
    options: RequestOptions = {}
  ): Promise<ApiResponse<T>> {
    const { cacheTtlMs, signal } = options;
    throwIfAborted(signal);
    const load = (loadSignal?: AbortSignal) =>
      this.executeWithRetry(
        "GET",
        (dispatchReady) =>
          this.client.get<T>(path, {
            params,
            signal: loadSignal,
            _dispatchReady: dispatchReady
          } as RetryableRequestConfig),
        loadSignal
      );
    if (!this.cache || cacheTtlMs === undefined) return load(signal);
    // The shared load must outlive a single caller, so it gets no signal; the caller only stops waiting.
    return raceAbort(
      this.cache.getOrLoad(cacheKey(path, params), cacheTtlMs, () => load()),
      signal
    );
  }

  async post<T = unknown>(
    path: string,
    data: Record<string, unknown> = {},
    options: RequestOptions = {}
  ): Promise<ApiResponse<T>> {
    const { signal } = options;
    return this.executeWithRetry(
      "POST",
      (dispatchReady) =>
        this.client.post<T>(path, data, {
          _dispatchSignal: signal,
          _dispatchReady: dispatchReady
        } as RetryableRequestConfig),
      signal
    );
  }

  async patch<T = unknown>(
    path: string,
    data: Record<string, unknown> = {},
    options: RequestOptions = {}
  ): Promise<ApiResponse<T>> {
    const { signal } = options;
    return this.executeWithRetry(
      "PATCH",
      (dispatchReady) =>
        this.client.patch<T>(path, data, {
          _dispatchSignal: signal,
          _dispatchReady: dispatchReady
        } as RetryableRequestConfig),
      signal
    );
  }

  private async handleResponseError(error: AxiosError): Promise<unknown> {
    const originalRequest = error.config as RetryableRequestConfig | undefined;
    if (error.response?.status !== 401 || !originalRequest || originalRequest._retry) {
      return Promise.reject(error);
    }

    const dispatchSignal =
      originalRequest._dispatchSignal ?? (originalRequest.signal as AbortSignal | undefined);
    throwIfAborted(dispatchSignal);
    originalRequest._retry = true;

    // Clear the token only if it is the one this request failed with.
    const usedHeader = String(originalRequest.headers?.Authorization ?? "");
    if (this.accessToken && usedHeader === `${BEARER_PREFIX}${this.accessToken}`) {
      this.accessToken = null;
    }

    await this.ensureAuthenticated(dispatchSignal);
    if (!this.accessToken) return Promise.reject(error);

    originalRequest.headers.Authorization = `${BEARER_PREFIX}${this.accessToken}`;
    this.throwIfQuotaBlocked();
    await this.throttle(dispatchSignal);
    this.throwIfQuotaBlocked();
    throwIfAborted(dispatchSignal);
    originalRequest._dispatchReady = true;
    return this.client(originalRequest);
  }

  private async ensureAuthenticated(signal?: AbortSignal): Promise<void> {
    if (this.hasUsableToken()) return;

    this.loginPromise ??= this.acquireToken().finally(() => {
      this.loginPromise = null;
    });
    await raceAbort(this.loginPromise, signal);
  }

  private hasUsableToken(): boolean {
    if (!this.accessToken) return false;
    return this.expiresAt === null || Date.now() < this.expiresAt - TOKEN_EXPIRY_MARGIN_MS;
  }

  private async acquireToken(): Promise<void> {
    if (this.refreshToken && (await this.tryRefresh())) return;
    await this.login();
  }

  /** Returns false if the server rejected the refresh token, so the caller can fall back. */
  private async tryRefresh(): Promise<boolean> {
    try {
      await this.requestToken({
        grant_type: "refresh_token",
        refresh_token: this.refreshToken ?? ""
      });
      return true;
    } catch (error) {
      if (!isAuthRejection(error)) throw error;
      this.refreshToken = null;
      return false;
    }
  }

  private async login(): Promise<void> {
    if (!this.config.username || !this.config.password) {
      throw new Error("METEOCONTROL_USERNAME or METEOCONTROL_PASSWORD is not configured.");
    }
    if (this.isInLoginCooldown()) {
      throw new Error(INVALID_CREDENTIALS_MESSAGE);
    }

    try {
      await this.requestToken({
        grant_type: "password",
        username: this.config.username,
        password: this.config.password
      });
      this.invalidCredentialsAt = null;
    } catch (error) {
      if (error instanceof OAuthRequestError && isAuthRejection(error)) {
        this.invalidCredentialsAt = Date.now();
        throw new Error(INVALID_CREDENTIALS_MESSAGE, { cause: error });
      }
      throw error;
    }
  }

  private isInLoginCooldown(): boolean {
    return (
      this.invalidCredentialsAt !== null &&
      Date.now() - this.invalidCredentialsAt < LOGIN_FAILURE_COOLDOWN_MS
    );
  }

  private async requestToken(grant: Record<string, string>): Promise<void> {
    this.throwIfOAuthQuotaBlocked();
    await this.throttleOAuth();
    let response: AxiosResponse;
    try {
      response = await axios.post(
        `${BASE_URL}/login`,
        new URLSearchParams({
          ...grant,
          client_id: this.config.clientId,
          client_secret: this.config.clientSecret
        }),
        {
          timeout: this.config.timeout,
          maxContentLength: this.config.maxResponseBytes,
          maxBodyLength: this.config.maxResponseBytes,
          maxRedirects: 0,
          headers: {
            "X-API-KEY": this.apiKey,
            "Content-Type": "application/x-www-form-urlencoded"
          }
        }
      );
    } catch (error) {
      const responseError = error as AxiosError;
      this.trackOAuthLimits(responseError.response, responseError.response?.status === 429);
      throw new OAuthRequestError(error);
    }
    this.trackOAuthLimits(response, false);

    const { access_token, refresh_token, expires_in } = response.data ?? {};
    if (typeof access_token !== "string" || access_token === "") {
      throw new Error("Login succeeded but no access token was returned by the MeteoControl API.");
    }
    this.accessToken = access_token;
    if (typeof refresh_token === "string" && refresh_token !== "") {
      this.refreshToken = refresh_token;
    }
    this.expiresAt = isPositiveNumber(expires_in) ? Date.now() + expires_in * 1000 : null;
  }

  private async throttle(signal?: AbortSignal): Promise<void> {
    throwIfAborted(signal);
    const previous = this.throttleTail;
    let releaseTurn!: () => void;
    const done = new Promise<void>((resolve) => {
      releaseTurn = resolve;
    });
    const tail = previous ? previous.then(() => done) : done;
    this.throttleTail = tail;

    try {
      if (previous) await raceAbort(previous, signal);
      for (;;) {
        throwIfAborted(signal);
        const target = Math.max(
          Date.now(),
          this.lastRequestTime + this.config.minInterval,
          this.rateLimitedUntil
        );
        await abortableSleep(target - Date.now(), signal);
        if (this.rateLimitedUntil <= Date.now()) {
          this.lastRequestTime = Date.now();
          return;
        }
      }
    } finally {
      releaseTurn();
      if (this.throttleTail === tail) this.throttleTail = null;
    }
  }

  /** Waits for OAuth's independently tracked minute block without blocking API calls. */
  private async throttleOAuth(): Promise<void> {
    const target = Math.max(this.oauthRateLimitedUntil, Date.now());
    await abortableSleep(target - Date.now());
    this.throwIfOAuthQuotaBlocked();
  }

  private trackOAuthLimits(response: { headers?: unknown } | undefined, exceeded: boolean): void {
    if (!response) return;
    const info = parseRateLimit(response.headers);
    const minuteUntil = blockedUntil(info, Date.now(), MAX_RATE_LIMIT_WAIT_MS, exceeded);
    if (minuteUntil !== null)
      this.oauthRateLimitedUntil = Math.max(this.oauthRateLimitedUntil, minuteUntil);
    if (info.remainingDay === 0) {
      this.oauthQuotaExhaustedUntil = Math.max(
        this.oauthQuotaExhaustedUntil,
        dailyQuotaBlockedUntil(info, Date.now())
      );
    }
  }

  private throwIfOAuthQuotaBlocked(): void {
    if (Date.now() < this.oauthQuotaExhaustedUntil) {
      throw new Error("OAuth token quota exhausted.");
    }
  }

  /** Records the rate limit state of a response. Returns true if it delays the next request. */
  private trackRateLimit(response: { headers?: unknown } | undefined, exceeded: boolean): boolean {
    if (!response) return false;
    const until = blockedUntil(
      parseRateLimit(response.headers),
      Date.now(),
      MAX_RATE_LIMIT_WAIT_MS,
      exceeded
    );
    if (until === null) return false;
    this.rateLimitedUntil = Math.max(this.rateLimitedUntil, until);
    return true;
  }

  private calculateBackoffDelay(attempt: number): number {
    const exponentialDelay = this.config.retryBaseDelay * Math.pow(2, attempt - 1);
    const jitter = exponentialDelay * 0.25 * (Math.random() * 2 - 1);
    return Math.min(exponentialDelay + jitter, MAX_BACKOFF_MS);
  }

  private shouldRetry(method: HttpMethod, error: AxiosError, attempt: number): boolean {
    if (attempt >= this.config.maxRetries) return false;
    // Retrying would download the oversized response again.
    if (isResponseTooLarge(error)) return false;
    if (method === "POST" || method === "PATCH") return error.response?.status === 429;
    if (!error.response) return true;
    return this.config.retryStatusCodes.includes(error.response.status);
  }

  /** Remembers an exhausted daily quota. Returns true if the response reported one. */
  private trackDailyQuota(response: { headers?: unknown } | undefined): boolean {
    if (!response) return false;
    const info = parseRateLimit(response.headers);
    if (info.remainingDay !== 0) return false;
    const until = dailyQuotaBlockedUntil(info, Date.now());
    // A later response must never shorten a block that is still running.
    if (until >= this.quotaExhaustedUntil) this.quotaResetRaw = info.resetDayRaw;
    this.quotaExhaustedUntil = Math.max(this.quotaExhaustedUntil, until);
    return true;
  }

  private throwIfQuotaBlocked(): void {
    if (Date.now() < this.quotaExhaustedUntil) throw new QuotaExhaustedError(this.quotaResetRaw);
  }

  private async executeWithRetry<T>(
    method: HttpMethod,
    operation: (dispatchReady: boolean) => Promise<AxiosResponse<T>>,
    signal?: AbortSignal
  ): Promise<ApiResponse<T>> {
    let lastError: AxiosError | undefined;

    for (let attempt = 1; attempt <= this.config.maxRetries; attempt++) {
      try {
        throwIfAborted(signal);
        this.throwIfQuotaBlocked();
        await this.ensureAuthenticated(signal);
        this.throwIfQuotaBlocked();
        await this.throttle(signal);
        this.throwIfQuotaBlocked();
        throwIfAborted(signal);
        const response = await operation(true);
        this.trackDailyQuota(response);
        this.trackRateLimit(response, false);
        return { status: response.status, data: response.data };
      } catch (error) {
        // A cancelled request is final: never retry it.
        if (signal?.aborted && !this.dispatchedWriteSignals.has(signal)) throw createAbortError();
        if (isAbortError(error)) throw error;
        if (error instanceof OAuthRequestError) throw error;
        if (axios.isAxiosError(error)) {
          lastError = error;
          const exceeded = error.response?.status === 429;
          // Keep policy enforcement at the operation boundary too. The response interceptor
          // records headers before 401 replay; this also covers adapter-level test doubles.
          const quotaExhausted = this.trackDailyQuota(error.response);
          const waitsForReset = this.trackRateLimit(error.response, exceeded);
          // Daily quota first: the minute window is irrelevant once the day is used up.
          if (exceeded && quotaExhausted) throw new QuotaExhaustedError(this.quotaResetRaw);
          if (this.shouldRetry(method, error, attempt)) {
            // The throttle already holds the retry back until the minute window resets.
            if (!waitsForReset) await abortableSleep(this.calculateBackoffDelay(attempt), signal);
            continue;
          }
        }
        throw error;
      }
    }

    throw lastError ?? new Error(`Request failed after ${this.config.maxRetries} attempts.`);
  }
}
