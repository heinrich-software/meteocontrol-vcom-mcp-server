/** Longest time a request waits for a rate limit window to reset (window is 60 s). */
export const MAX_RATE_LIMIT_WAIT_MS = 65_000;

export interface RateLimitInfo {
  remainingMinute: number | null;
  /** Epoch ms at which the minute window resets, or null if absent or unparsable. */
  resetMinute: number | null;
  remainingDay: number | null;
  /** Day reset header exactly as the server sent it. */
  resetDayRaw: string | null;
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
    resetDayRaw: readHeader(headers, "x-ratelimit-reset-day")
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
  const wait = waitUntilMs(info.resetMinute, now, capMs);
  return wait > 0 ? now + wait : null;
}
