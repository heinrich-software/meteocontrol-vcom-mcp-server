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

type HttpMethod = "GET" | "POST" | "PATCH";

export interface HttpErrorOptions {
  status?: number;
  code?: string;
  headers?: Record<string, string>;
  isNetworkError?: boolean;
  responseTooLarge?: boolean;
}

export class HttpError extends Error {
  readonly status?: number;
  readonly code?: string;
  readonly headers?: Record<string, string>;
  readonly isNetworkError: boolean;
  readonly responseTooLarge: boolean;

  constructor(message: string, options: HttpErrorOptions = {}) {
    super(message);
    this.name = "HttpError";
    this.status = options.status;
    this.code = options.code;
    this.headers = options.headers;
    this.isNetworkError = options.isNetworkError ?? false;
    this.responseTooLarge = options.responseTooLarge ?? false;
  }
}

function extractStatus(error: unknown): number | undefined {
  if (error instanceof HttpError) return error.status;
  if (!error || typeof error !== "object") return undefined;
  const record = error as { status?: unknown; response?: { status?: unknown } };
  if (typeof record.status === "number") return record.status;
  return typeof record.response?.status === "number" ? record.response.status : undefined;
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

export function isResponseTooLarge(error: unknown): boolean {
  if (error instanceof HttpError && error.responseTooLarge) return true;
  if (!error || typeof error !== "object") return false;
  const { code, message, response } = error as {
    code?: unknown;
    message?: unknown;
    response?: unknown;
  };
  if (typeof message === "string" && message.includes("maxContentLength")) return true;
  return code === "ERR_BAD_RESPONSE" && !response;
}

function cacheKey(path: string, params: Record<string, unknown>): string {
  const sorted = Object.keys(params)
    .filter((key) => params[key] !== undefined)
    .sort()
    .map((key) => [key, params[key]]);
  return `${path}?${JSON.stringify(sorted)}`;
}

function buildUrl(baseUrl: string, path: string, params?: Record<string, unknown>): string {
  if (!path.startsWith("/") || path.startsWith("//")) {
    throw new Error("Invalid API path.");
  }
  const url = `${baseUrl}${path}`;
  if (!params) return url;
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) search.append(key, String(value));
  }
  const qs = search.toString();
  return qs ? `${url}?${qs}` : url;
}

function headersToRecord(
  headers: Headers | Record<string, string> | undefined
): Record<string, string> {
  const result: Record<string, string> = {};
  if (!headers) return result;
  if (typeof (headers as Headers).forEach === "function") {
    (headers as Headers).forEach((value, key) => {
      result[key.toLowerCase()] = value;
    });
    return result;
  }
  for (const [key, value] of Object.entries(headers)) {
    if (typeof value === "string") result[key.toLowerCase()] = value;
  }
  return result;
}

function isPositiveNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

function isAuthRejection(error: unknown): boolean {
  const status = error instanceof OAuthRequestError ? error.status : extractStatus(error);
  return status === 400 || status === 401;
}

async function readBoundedText(response: Response, maxBytes: number): Promise<string> {
  const contentLength = response.headers?.get?.("content-length");
  if (contentLength !== null && contentLength !== undefined) {
    const declared = Number(contentLength);
    if (Number.isFinite(declared) && declared > maxBytes) {
      await response.body?.cancel?.().catch(() => undefined);
      throw new HttpError(`maxContentLength size of ${maxBytes} exceeded`, {
        code: "ERR_BAD_RESPONSE",
        responseTooLarge: true
      });
    }
  }

  if (response.body && typeof response.body.getReader === "function") {
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => undefined);
          throw new HttpError(`maxContentLength size of ${maxBytes} exceeded`, {
            code: "ERR_BAD_RESPONSE",
            responseTooLarge: true
          });
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    return Buffer.concat(chunks, total).toString("utf8");
  }

  const text = await response.text();
  if (Buffer.byteLength(text, "utf8") > maxBytes) {
    throw new HttpError(`maxContentLength size of ${maxBytes} exceeded`, {
      code: "ERR_BAD_RESPONSE",
      responseTooLarge: true
    });
  }
  return text;
}

function parseResponseData<T>(text: string): T {
  if (text === "") return "" as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    return text as T;
  }
}

export class HttpSession {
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
  }

  async get<T = unknown>(
    path: string,
    params: Record<string, unknown> = {},
    options: RequestOptions = {}
  ): Promise<ApiResponse<T>> {
    const { cacheTtlMs, signal } = options;
    throwIfAborted(signal);
    const load = (loadSignal?: AbortSignal) =>
      this.executeWithRetry<T>("GET", path, { params }, loadSignal);
    if (!this.cache || cacheTtlMs === undefined) return load(signal);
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
    return this.executeWithRetry<T>("POST", path, { data }, options.signal);
  }

  async patch<T = unknown>(
    path: string,
    data: Record<string, unknown> = {},
    options: RequestOptions = {}
  ): Promise<ApiResponse<T>> {
    return this.executeWithRetry<T>("PATCH", path, { data }, options.signal);
  }

  private async sendApiRequest<T>(
    method: HttpMethod,
    path: string,
    payload: { params?: Record<string, unknown>; data?: Record<string, unknown> },
    signal: AbortSignal | undefined,
    replayed = false
  ): Promise<ApiResponse<T>> {
    const url = buildUrl(BASE_URL, path, payload.params);
    const usedToken = this.accessToken;
    const headers: Record<string, string> = {
      "X-API-KEY": this.apiKey,
      Accept: "application/json"
    };
    if (usedToken) headers.Authorization = `${BEARER_PREFIX}${usedToken}`;

    let body: string | undefined;
    if (method === "POST" || method === "PATCH") {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(payload.data ?? {});
      if (Buffer.byteLength(body, "utf8") > this.config.maxResponseBytes) {
        throw new HttpError(`maxBodyLength size of ${this.config.maxResponseBytes} exceeded`, {
          code: "ERR_BAD_REQUEST"
        });
      }
    }

    const write = method === "POST" || method === "PATCH";
    const timeoutSignal = AbortSignal.timeout(this.config.timeout);
    const response = await this.performFetch(url, method, headers, body, timeoutSignal, signal);
    const responseHeaders = headersToRecord(response.headers);
    const quotaExhausted = this.trackDailyQuota(responseHeaders);
    const exceeded = response.status === 429;
    this.trackRateLimit(responseHeaders, exceeded);

    if (quotaExhausted && response.status === 401) {
      await response.body?.cancel?.().catch(() => undefined);
      throw new QuotaExhaustedError(this.quotaResetRaw);
    }

    if (response.status === 401 && !replayed) {
      await response.body?.cancel?.().catch(() => undefined);
      throwIfAborted(signal);
      if (this.accessToken && usedToken === this.accessToken) {
        this.accessToken = null;
      }
      await this.ensureAuthenticated(signal);
      if (!this.accessToken) {
        throw new HttpError("Request failed with status code 401", {
          status: 401,
          headers: responseHeaders
        });
      }
      this.throwIfQuotaBlocked();
      await this.throttle(signal);
      this.throwIfQuotaBlocked();
      throwIfAborted(signal);
      return this.sendApiRequest<T>(method, path, payload, signal, true);
    }

    if (exceeded && quotaExhausted) {
      await response.body?.cancel?.().catch(() => undefined);
      throw new QuotaExhaustedError(this.quotaResetRaw);
    }

    if (response.status < 200 || response.status >= 300) {
      await response.body?.cancel?.().catch(() => undefined);
      throw new HttpError(`Request failed with status code ${response.status}`, {
        status: response.status,
        headers: responseHeaders
      });
    }

    let text: string;
    try {
      text = await readBoundedText(response, this.config.maxResponseBytes);
    } catch (error) {
      throw this.normalizeTransportError(error, write, timeoutSignal, signal);
    }
    return { status: response.status, data: parseResponseData<T>(text) };
  }

  private normalizeTransportError(
    error: unknown,
    write: boolean,
    timeoutSignal: AbortSignal,
    signal?: AbortSignal
  ): Error {
    if (error instanceof HttpError) return error;
    if (!write && signal?.aborted) return createAbortError();
    if (timeoutSignal.aborted) {
      return new HttpError("Request timeout.", {
        code: "ECONNABORTED",
        isNetworkError: true
      });
    }
    if (isAbortError(error)) return createAbortError();
    const message = error instanceof Error ? error.message : "Network error";
    return new HttpError(message, { isNetworkError: true });
  }

  private async performFetch(
    url: string,
    method: HttpMethod,
    headers: Record<string, string>,
    body: string | undefined,
    timeoutSignal: AbortSignal,
    signal?: AbortSignal
  ): Promise<Response> {
    const write = method === "POST" || method === "PATCH";
    throwIfAborted(signal);
    if (write && signal) {
      this.dispatchedWriteSignals.add(signal);
    }

    const fetchSignal = !write && signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;

    try {
      return await globalThis.fetch(url, {
        method,
        headers,
        body,
        redirect: "manual",
        signal: fetchSignal
      });
    } catch (error) {
      throw this.normalizeTransportError(error, write, timeoutSignal, signal);
    }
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

    const body = new URLSearchParams({
      ...grant,
      client_id: this.config.clientId,
      client_secret: this.config.clientSecret
    }).toString();

    let response: Response;
    let data: Record<string, unknown>;
    try {
      const timeoutSignal = AbortSignal.timeout(this.config.timeout);
      response = await globalThis.fetch(`${BASE_URL}/login`, {
        method: "POST",
        headers: {
          "X-API-KEY": this.apiKey,
          "Content-Type": "application/x-www-form-urlencoded",
          Accept: "application/json"
        },
        body,
        redirect: "manual",
        signal: timeoutSignal
      });
      const responseHeaders = headersToRecord(response.headers);
      if (response.status < 200 || response.status >= 300) {
        this.trackOAuthLimits(responseHeaders, response.status === 429);
        await response.body?.cancel?.().catch(() => undefined);
        throw new HttpError(`Request failed with status code ${response.status}`, {
          status: response.status,
          headers: responseHeaders
        });
      }
      this.trackOAuthLimits(responseHeaders, false);
      const text = await readBoundedText(response, this.config.maxResponseBytes);
      const parsed = parseResponseData<unknown>(text);
      data = parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
    } catch (error) {
      throw new OAuthRequestError(error);
    }

    const { access_token, refresh_token, expires_in } = data;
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

  private async throttleOAuth(): Promise<void> {
    const target = Math.max(this.oauthRateLimitedUntil, Date.now());
    await abortableSleep(target - Date.now());
    this.throwIfOAuthQuotaBlocked();
  }

  private trackOAuthLimits(headers: Record<string, string> | undefined, exceeded: boolean): void {
    if (!headers) return;
    const info = parseRateLimit(headers);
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

  private trackRateLimit(headers: Record<string, string> | undefined, exceeded: boolean): boolean {
    if (!headers) return false;
    const until = blockedUntil(
      parseRateLimit(headers),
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

  private shouldRetry(method: HttpMethod, error: HttpError, attempt: number): boolean {
    if (attempt >= this.config.maxRetries) return false;
    if (isResponseTooLarge(error)) return false;
    if (method === "POST" || method === "PATCH") return error.status === 429;
    if (error.status === undefined) return error.isNetworkError;
    return this.config.retryStatusCodes.includes(error.status);
  }

  private trackDailyQuota(headers: Record<string, string> | undefined): boolean {
    if (!headers) return false;
    const info = parseRateLimit(headers);
    if (info.remainingDay !== 0) return false;
    const until = dailyQuotaBlockedUntil(info, Date.now());
    if (until >= this.quotaExhaustedUntil) this.quotaResetRaw = info.resetDayRaw;
    this.quotaExhaustedUntil = Math.max(this.quotaExhaustedUntil, until);
    return true;
  }

  private throwIfQuotaBlocked(): void {
    if (Date.now() < this.quotaExhaustedUntil) throw new QuotaExhaustedError(this.quotaResetRaw);
  }

  private async executeWithRetry<T>(
    method: HttpMethod,
    path: string,
    payload: { params?: Record<string, unknown>; data?: Record<string, unknown> },
    signal?: AbortSignal
  ): Promise<ApiResponse<T>> {
    let lastError: HttpError | undefined;

    for (let attempt = 1; attempt <= this.config.maxRetries; attempt++) {
      try {
        throwIfAborted(signal);
        this.throwIfQuotaBlocked();
        await this.ensureAuthenticated(signal);
        this.throwIfQuotaBlocked();
        await this.throttle(signal);
        this.throwIfQuotaBlocked();
        throwIfAborted(signal);
        return await this.sendApiRequest<T>(method, path, payload, signal);
      } catch (error) {
        if (signal?.aborted && !this.dispatchedWriteSignals.has(signal)) throw createAbortError();
        if (isAbortError(error)) throw error;
        if (error instanceof OAuthRequestError || error instanceof QuotaExhaustedError) {
          throw error;
        }
        if (error instanceof HttpError) {
          lastError = error;
          const waitsForReset = this.rateLimitedUntil > Date.now();
          if (this.shouldRetry(method, error, attempt)) {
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
