export interface VcomClientConfig {
  /** Request timeout in milliseconds (default: 30000) */
  timeout?: number;
  /** Maximum number of retry attempts (default: 3) */
  maxRetries?: number;
  /** Base delay for exponential backoff in ms (default: 1000) */
  retryBaseDelay?: number;
  /** HTTP status codes that should trigger a retry (default: [429, 500, 502, 503, 504]) */
  retryStatusCodes?: number[];
  /** Minimum interval between requests in milliseconds (default: 2000) */
  minInterval?: number;
  /** Maximum response and request body size in bytes (default: 20000000) */
  maxResponseBytes?: number;
  /** MeteoControl VCOM username */
  username?: string;
  /** MeteoControl VCOM password */
  password?: string;
  /** OAuth client ID (default: the public meteocontrol client "vcom-api") */
  clientId?: string;
  /** OAuth client secret (default: the public secret documented by meteocontrol) */
  clientSecret?: string;
  /** Cache static metadata in memory (default: true) */
  cache?: boolean;
}

export interface MeasurementResponse {
  data: Record<string, Array<{ timestamp: string; value: unknown; interval?: number }>>;
}

export interface MeasurementPoint {
  timestamp: string;
  type: string;
  value: number | null;
  systemKey: string;
}

export interface RequestOptions {
  /** Aborts local waits and GET requests when the caller cancels. */
  signal?: AbortSignal;
  /** Cache the response in memory for this many milliseconds (GET only). */
  cacheTtlMs?: number;
}

/** Options every client method accepts. */
export type CallOptions = Pick<RequestOptions, "signal">;

/** The part of an HTTP response the clients use. Nothing else is kept, so nothing else is cached. */
export interface ApiResponse<T> {
  status: number;
  data: T;
}
