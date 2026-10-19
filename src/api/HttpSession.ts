import axios, { AxiosError, AxiosInstance, AxiosResponse, InternalAxiosRequestConfig } from "axios";
import { VcomClientConfig } from "./types";

export const BASE_URL = "https://api.meteocontrol.de/v2";

export const DEFAULT_CONFIG: Required<VcomClientConfig> = {
  timeout: 30000,
  maxRetries: 3,
  retryBaseDelay: 1000,
  retryStatusCodes: [429, 500, 502, 503, 504],
  minInterval: 1000,
  maxResponseBytes: 20_000_000,
  username: "",
  password: ""
};

type RetryableRequestConfig = InternalAxiosRequestConfig & { _retry?: boolean };
type HttpMethod = "GET" | "POST" | "PATCH";

const MAX_BACKOFF_MS = 30000;
const BEARER_PREFIX = "Bearer ";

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

/**
 * Shared HTTP session for all VCOM sub-clients.
 * Owns the axios instance, the access token, the global throttle and the retry policy.
 */
export class HttpSession {
  private readonly client: AxiosInstance;
  private readonly config: Required<VcomClientConfig>;
  private readonly apiKey: string;
  private accessToken: string | null = null;
  private loginPromise: Promise<void> | null = null;
  private lastRequestTime: number = 0;

  constructor(apiKey: string, config: VcomClientConfig = {}) {
    this.apiKey = apiKey;
    this.config = { ...DEFAULT_CONFIG, ...config };

    this.client = axios.create({
      baseURL: BASE_URL,
      timeout: this.config.timeout,
      maxContentLength: this.config.maxResponseBytes,
      maxBodyLength: this.config.maxResponseBytes,
      headers: {
        "X-API-KEY": this.apiKey,
        "Content-Type": "application/json",
        Accept: "application/json"
      }
    });

    this.client.interceptors.request.use(async (requestConfig) => {
      if (requestConfig.url === "/login") return requestConfig;

      await this.ensureAuthenticated();
      if (this.accessToken) {
        requestConfig.headers.Authorization = `${BEARER_PREFIX}${this.accessToken}`;
      }
      return requestConfig;
    });

    this.client.interceptors.response.use(
      (response) => response,
      (error: AxiosError) => this.handleResponseError(error)
    );
  }

  async get<T = unknown>(
    path: string,
    params: Record<string, unknown> = {}
  ): Promise<AxiosResponse<T>> {
    return this.executeWithRetry("GET", () => this.client.get<T>(path, { params }));
  }

  async post<T = unknown>(
    path: string,
    data: Record<string, unknown> = {}
  ): Promise<AxiosResponse<T>> {
    return this.executeWithRetry("POST", () => this.client.post<T>(path, data));
  }

  async patch<T = unknown>(
    path: string,
    data: Record<string, unknown> = {}
  ): Promise<AxiosResponse<T>> {
    return this.executeWithRetry("PATCH", () => this.client.patch<T>(path, data));
  }

  private async handleResponseError(error: AxiosError): Promise<unknown> {
    const originalRequest = error.config as RetryableRequestConfig | undefined;
    if (
      error.response?.status !== 401 ||
      !originalRequest ||
      originalRequest._retry ||
      originalRequest.url === "/login"
    ) {
      return Promise.reject(error);
    }

    originalRequest._retry = true;

    // Clear the token only if it is the one this request failed with.
    const usedHeader = String(originalRequest.headers?.Authorization ?? "");
    if (this.accessToken && usedHeader === `${BEARER_PREFIX}${this.accessToken}`) {
      this.accessToken = null;
    }

    await this.ensureAuthenticated();
    if (!this.accessToken) return Promise.reject(error);

    originalRequest.headers.Authorization = `${BEARER_PREFIX}${this.accessToken}`;
    return this.client(originalRequest);
  }

  private async ensureAuthenticated(): Promise<void> {
    if (this.accessToken) return;

    this.loginPromise ??= this.login().finally(() => {
      this.loginPromise = null;
    });
    await this.loginPromise;
  }

  private async login(): Promise<void> {
    if (!this.config.username || !this.config.password) {
      throw new Error("METEOCONTROL_USERNAME or METEOCONTROL_PASSWORD is not configured.");
    }

    try {
      const response = await axios.post(
        `${BASE_URL}/login`,
        new URLSearchParams({
          grant_type: "password",
          username: this.config.username,
          password: this.config.password
        }),
        {
          timeout: this.config.timeout,
          headers: {
            "X-API-KEY": this.apiKey,
            "Content-Type": "application/x-www-form-urlencoded"
          }
        }
      );

      const token: unknown = response.data?.access_token;
      if (typeof token !== "string" || token === "") {
        throw new Error(
          "Login succeeded but no access token was returned by the MeteoControl API."
        );
      }
      this.accessToken = token;
    } catch (error) {
      if (axios.isAxiosError(error) && error.response?.status === 401) {
        throw new Error("Invalid MeteoControl username or password.");
      }
      throw error;
    }
  }

  /**
   * Throttles requests to ensure compliance with rate limits.
   * Allows parallel calls to be queued accurately.
   */
  private async throttle(): Promise<void> {
    const now = Date.now();
    const targetTime = Math.max(now, this.lastRequestTime + this.config.minInterval);
    const wait = targetTime - now;
    this.lastRequestTime = targetTime;

    if (wait > 0) {
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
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
    // POST is not idempotent: retry only when the server rejected it up front (429).
    if (method === "POST") return error.response?.status === 429;
    if (!error.response) return true;
    return this.config.retryStatusCodes.includes(error.response.status);
  }

  private async executeWithRetry<T>(
    method: HttpMethod,
    operation: () => Promise<AxiosResponse<T>>
  ): Promise<AxiosResponse<T>> {
    let lastError: AxiosError | undefined;

    for (let attempt = 1; attempt <= this.config.maxRetries; attempt++) {
      try {
        await this.throttle();
        return await operation();
      } catch (error) {
        if (axios.isAxiosError(error)) {
          lastError = error;
          if (this.shouldRetry(method, error, attempt)) {
            const delay = this.calculateBackoffDelay(attempt);
            await new Promise((resolve) => setTimeout(resolve, delay));
            continue;
          }
        }
        throw error;
      }
    }

    throw lastError ?? new Error(`Request failed after ${this.config.maxRetries} attempts.`);
  }
}
