/** Longest time a request waits for a rate limit window to reset (window is 60 s). */
export const MAX_RATE_LIMIT_WAIT_MS = 65_000;

/** How long the daily quota stays blocked when the response has no usable reset time. */
export const QUOTA_FALLBACK_BLOCK_MS = 60_000;
/** Longest time the daily quota stays blocked. */
export const MAX_QUOTA_BLOCK_MS = 86_400_000;

export interface RateLimitInfo {
  remainingMinute: number | null;
  /** Epoch ms at which the minute window resets, or null if absent or unparsable. */
  resetMinute: number | null;
  remainingDay: number | null;
  /** Day reset header exactly as the server sent it. */
  resetDayRaw: string | null;
  /** Epoch ms of the response `Date` header, or null if absent or unparsable. */
  serverDate: number | null;
}

/** Thrown when the daily request quota is used up. Retrying before the reset is pointless. */
export class QuotaExhaustedError extends Error {
  constructor(readonly resetAt: string | null) {
    super("Daily API quota exhausted.");
    this.name = "QuotaExhaustedError";
  }
}

function readHeader(headers: unknown, name: string): string | null {
  if (!headers || typeof headers !== "object") return null;
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() !== name) continue;
    if (typeof value === "string") return value;
    if (typeof value === "number") return String(value);
  }
  return null;
}

function parseCount(value: string | null): number | null {
  if (value === null || !/^\d+$/.test(value.trim())) return null;
  return Number(value);
}

function parseDate(value: string | null): number | null {
  if (value === null) return null;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? null : parsed;
}

/** Reads the X-RateLimit-* response headers case-insensitively. */
export function parseRateLimit(headers: unknown): RateLimitInfo {
  return {
    remainingMinute: parseCount(readHeader(headers, "x-ratelimit-remaining-minute")),
    resetMinute: parseDate(readHeader(headers, "x-ratelimit-reset-minute")),
    remainingDay: parseCount(readHeader(headers, "x-ratelimit-remaining-day")),
    resetDayRaw: readHeader(headers, "x-ratelimit-reset-day"),
    serverDate: parseDate(readHeader(headers, "date"))
  };
}

/** Milliseconds from `now` until `resetAt`, clamped to [0, capMs]. */
export function waitUntilMs(resetAt: number | null, now: number, capMs: number): number {
  if (resetAt === null) return 0;
  return Math.min(Math.max(resetAt - now, 0), capMs);
}

/**
 * Earliest epoch ms at which the next request may start, or null if no wait is needed.
 * With `exceeded` (HTTP 429) the minute window counts as used up whatever the remaining count says.
 */
export function blockedUntil(
  info: RateLimitInfo,
  now: number,
  capMs: number,
  exceeded: boolean
): number | null {
  if (!exceeded && info.remainingMinute !== 0) return null;
  const wait = waitUntilMs(info.resetMinute, info.serverDate ?? now, capMs);
  return wait > 0 ? now + wait : null;
}

/**
 * Epoch ms until which no request may start because the daily quota is used up.
 * The reset is measured against the server `Date` header when present, so a skewed local
 * clock does not matter. A missing or unparsable reset blocks for 60 seconds. The block is capped at 24 hours.
 */
export function dailyQuotaBlockedUntil(info: RateLimitInfo, now: number): number {
  const reset = parseDate(info.resetDayRaw);
  if (reset === null) return now + QUOTA_FALLBACK_BLOCK_MS;
  const wait = reset - (info.serverDate ?? now);
  return now + Math.min(wait, MAX_QUOTA_BLOCK_MS);
}
