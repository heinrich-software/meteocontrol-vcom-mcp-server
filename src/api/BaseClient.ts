import axios, { AxiosInstance, AxiosError, AxiosResponse } from "axios";
import { VcomClientConfig } from "./types";

export const BASE_URL = "https://api.meteocontrol.de/v2";

export const DEFAULT_CONFIG: Required<VcomClientConfig> = {
  timeout: 30000,
  maxRetries: 3,
  retryBaseDelay: 1000,
  retryStatusCodes: [429, 500, 502, 503, 504],
  minInterval: 1000,
  username: "",
  password: ""
};

export abstract class BaseClient {
  protected client: AxiosInstance;
  private lastRequestTime: number = 0;
  protected readonly config: Required<VcomClientConfig>;
  private apiKey: string;
  private accessToken: string | null = null;
  private isAuthenticating: boolean = false;
  private authPromise: Promise<void> | null = null;

  constructor(apiKey: string, config: VcomClientConfig = {}) {
    this.apiKey = apiKey;
    this.config = { ...DEFAULT_CONFIG, ...config };

    this.client = axios.create({
      baseURL: BASE_URL,
      timeout: this.config.timeout,
      headers: {
        "X-API-KEY": this.apiKey,
        "Content-Type": "application/json",
        Accept: "application/json"
      }
    });

    // Add request interceptor to attach bearer token
    this.client.interceptors.request.use(async (config) => {
      // Don't intercept the login request itself
      if (config.url === "/login") return config;

      await this.ensureAuthenticated();
      if (this.accessToken) {
        config.headers.Authorization = `Bearer ${this.accessToken}`;
      }
      return config;
    });

    // Add response interceptor to handle token expiration (401)
    this.client.interceptors.response.use(
      (response) => response,
      async (error: AxiosError) => {
        const originalRequest = error.config;
        if (
          error.response?.status === 401 &&
          originalRequest &&
          !(originalRequest as any)._retry &&
          originalRequest.url !== "/login"
        ) {
          (originalRequest as any)._retry = true;
          this.accessToken = null; // Clear expired token
          await this.login();
          if (this.accessToken) {
            originalRequest.headers.Authorization = `Bearer ${this.accessToken}`;
            return this.client(originalRequest);
          }
        }
        return Promise.reject(error);
      }
    );
  }

  private async ensureAuthenticated(): Promise<void> {
    if (this.accessToken) return;
    if (this.isAuthenticating && this.authPromise) return this.authPromise;

    this.isAuthenticating = true;
    this.authPromise = this.login();
    try {
      await this.authPromise;
    } finally {
      this.isAuthenticating = false;
      this.authPromise = null;
    }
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
          headers: {
            "X-API-KEY": this.apiKey,
            "Content-Type": "application/x-www-form-urlencoded"
          }
        }
      );

      this.accessToken = response.data.access_token;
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
    return Math.min(exponentialDelay + jitter, 30000);
  }

  private shouldRetry(error: AxiosError, attempt: number): boolean {
    if (attempt >= this.config.maxRetries) return false;
    if (!error.response) return true;
    return this.config.retryStatusCodes.includes(error.response.status);
  }

  protected async executeWithRetry<T>(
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
          if (this.shouldRetry(error, attempt)) {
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

  protected async _get<T = unknown>(
    path: string,
    params: Record<string, unknown> = {}
  ): Promise<AxiosResponse<T>> {
    return this.executeWithRetry(() => this.client.get<T>(path, { params }));
  }

  protected async _post<T = unknown>(
    path: string,
    data: Record<string, unknown> = {}
  ): Promise<AxiosResponse<T>> {
    return this.executeWithRetry(() => this.client.post<T>(path, data));
  }

  protected async _patch<T = unknown>(
    path: string,
    data: Record<string, unknown> = {}
  ): Promise<AxiosResponse<T>> {
    return this.executeWithRetry(() => this.client.patch<T>(path, data));
  }

  protected encode(val: string): string {
    return encodeURIComponent(val);
  }
}
