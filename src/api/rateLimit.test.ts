import {
  QuotaExhaustedError,
  blockedUntil,
  dailyQuotaBlockedUntil,
  parseRateLimit,
  waitUntilMs
} from "./rateLimit";

const RESET_MINUTE = "Thu, 25 Feb 2016 10:32:57 GMT";
const RESET_DAY = "Fri, 26 Feb 2016 10:31:31 GMT";

describe("parseRateLimit", () => {
  it("reads all rate limit headers", () => {
    const info = parseRateLimit({
      "x-ratelimit-remaining-minute": "0",
      "x-ratelimit-reset-minute": RESET_MINUTE,
      "x-ratelimit-remaining-day": "328",
      "x-ratelimit-reset-day": RESET_DAY,
      date: "Thu, 25 Feb 2016 10:32:27 GMT"
    });

    expect(info).toEqual({
      remainingMinute: 0,
      resetMinute: Date.parse(RESET_MINUTE),
      remainingDay: 328,
      resetDayRaw: RESET_DAY,
      serverDate: Date.parse("Thu, 25 Feb 2016 10:32:27 GMT")
    });
  });

  it("matches header names case-insensitively", () => {
    const info = parseRateLimit({
      "X-RateLimit-Remaining-Minute": "5",
      "X-RATELIMIT-RESET-DAY": RESET_DAY
    });

    expect(info.remainingMinute).toBe(5);
    expect(info.resetDayRaw).toBe(RESET_DAY);
  });

  it("accepts numeric header values", () => {
    expect(parseRateLimit({ "x-ratelimit-remaining-day": 0 }).remainingDay).toBe(0);
  });

  it("returns nulls for missing or malformed headers", () => {
    const empty = {
      remainingMinute: null,
      resetMinute: null,
      remainingDay: null,
      resetDayRaw: null,
      serverDate: null
    };
    expect(parseRateLimit(undefined)).toEqual(empty);
    expect(parseRateLimit(null)).toEqual(empty);
    expect(parseRateLimit("nope")).toEqual(empty);
    expect(parseRateLimit({})).toEqual(empty);
    expect(
      parseRateLimit({
        "x-ratelimit-remaining-minute": "many",
        "x-ratelimit-reset-minute": "not a date",
        date: "yesterday"
      })
    ).toEqual(empty);
  });
});

describe("waitUntilMs", () => {
  it("returns the time until the reset", () => {
    expect(waitUntilMs(10_000, 4_000, 65_000)).toBe(6_000);
  });

  it("caps the wait", () => {
    expect(waitUntilMs(1_000_000, 0, 65_000)).toBe(65_000);
  });

  it("returns 0 for a missing or past reset", () => {
    expect(waitUntilMs(null, 0, 65_000)).toBe(0);
    expect(waitUntilMs(1_000, 5_000, 65_000)).toBe(0);
  });
});

describe("blockedUntil", () => {
  const info = (
    remainingMinute: number | null,
    resetMinute: number | null,
    serverDate: number | null = null
  ) => ({
    remainingMinute,
    resetMinute,
    remainingDay: null,
    resetDayRaw: null,
    serverDate
  });

  it("blocks until the reset when the minute window is used up", () => {
    expect(blockedUntil(info(0, 30_000), 0, 65_000, false)).toBe(30_000);
  });

  it("does not block while requests remain", () => {
    expect(blockedUntil(info(3, 30_000), 0, 65_000, false)).toBeNull();
  });

  it("blocks regardless of the remaining count when forced", () => {
    expect(blockedUntil(info(null, 30_000), 0, 65_000, true)).toBe(30_000);
  });

  it("returns null without a usable reset time", () => {
    expect(blockedUntil(info(0, null), 0, 65_000, true)).toBeNull();
    expect(blockedUntil(info(0, 1_000), 5_000, 65_000, true)).toBeNull();
  });

  it("applies the cap", () => {
    expect(blockedUntil(info(0, 1_000_000), 10_000, 65_000, false)).toBe(75_000);
  });

  it("measures the wait against the server clock when the local clock is behind", () => {
    const now = 1_000_000;
    const serverDate = now + 3_600_000;
    expect(blockedUntil(info(0, serverDate + 30_000, serverDate), now, 65_000, false)).toBe(
      now + 30_000
    );
  });

  it("measures the wait against the server clock when the local clock is ahead", () => {
    const now = 10_000_000;
    const serverDate = now - 3_600_000;
    expect(blockedUntil(info(0, serverDate + 30_000, serverDate), now, 65_000, true)).toBe(
      now + 30_000
    );
  });

  it("falls back to the local clock without a Date header", () => {
    expect(blockedUntil(info(0, 40_000, null), 10_000, 65_000, false)).toBe(40_000);
  });

  it("does not block when the reset is not after the server time", () => {
    const serverDate = 5_000_000;
    expect(blockedUntil(info(0, serverDate - 1, serverDate), 0, 65_000, true)).toBeNull();
  });
});

describe("dailyQuotaBlockedUntil", () => {
  const DAY_MS = 86_400_000;
  const info = (resetDayRaw: string | null, serverDate: number | null = null) => ({
    remainingMinute: null,
    resetMinute: null,
    remainingDay: 0,
    resetDayRaw,
    serverDate
  });
  const now = Date.parse("Thu, 25 Feb 2016 10:31:57 GMT");

  it("blocks until the day reset", () => {
    expect(dailyQuotaBlockedUntil(info(RESET_DAY), now)).toBe(Date.parse(RESET_DAY));
  });

  it("uses the server clock for the day reset", () => {
    const serverDate = now + 3_600_000;
    const resetDay = new Date(serverDate + 2 * 3_600_000).toUTCString();
    expect(dailyQuotaBlockedUntil(info(resetDay, serverDate), now)).toBe(now + 2 * 3_600_000);
  });

  it("blocks for 60 seconds when the reset is missing or unparsable", () => {
    expect(dailyQuotaBlockedUntil(info(null), now)).toBe(now + 60_000);
    expect(dailyQuotaBlockedUntil(info("soon"), now)).toBe(now + 60_000);
  });

  it("caps the block at 24 hours", () => {
    const farReset = new Date(now + 10 * DAY_MS).toUTCString();
    expect(dailyQuotaBlockedUntil(info(farReset), now)).toBe(now + DAY_MS);
  });

  it("does not block for a reset in the past", () => {
    expect(dailyQuotaBlockedUntil(info("Wed, 24 Feb 2016 10:00:00 GMT"), now)).toBeLessThanOrEqual(
      now
    );
  });
});

describe("QuotaExhaustedError", () => {
  it("carries the reset time", () => {
    const error = new QuotaExhaustedError(RESET_DAY);

    expect(error).toBeInstanceOf(Error);
    expect(error.message).toBe("Daily API quota exhausted.");
    expect(error.resetAt).toBe(RESET_DAY);
  });
});
