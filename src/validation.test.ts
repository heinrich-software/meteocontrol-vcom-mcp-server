import {
  BULK_MAX_SPAN,
  MAX_SPAN,
  abbreviationSchema,
  bulkResolutionSchema,
  dateSchema,
  datetimeSchema,
  forecastCategorySchema,
  forecastResolutionSchema,
  forecastWindowError,
  idSchema,
  isValidRange,
  measurementResolutionSchema,
  pairError,
  satelliteResolutionSchema,
  spanError,
  systemKeySchema,
  ticketIdSchema
} from "./validation";

describe("dateSchema", () => {
  test.each([
    "2026-02-28",
    "2026-02-28T10:00:00Z",
    "2026-02-28T10:00:00.123+02:00",
    "2026-02-28T10:00:00-11:30",
    "2026-02-28T10:00:00"
  ])("accepts %s", (value) => {
    expect(dateSchema.safeParse(value).success).toBe(true);
  });

  test.each([
    "2026-13-01",
    "2026-02-30",
    "2026-02-28T25:00:00Z",
    "28.02.2026",
    "2026-02-28T10:00:00+99:99",
    "2026-02-28T10:00:00+24:00",
    "2026-02-28T10:00:00+05:99"
  ])("rejects %s", (value) => {
    expect(dateSchema.safeParse(value).success).toBe(false);
  });
});

describe("datetimeSchema", () => {
  test.each([
    "2026-02-28T10:00:00Z",
    "2026-02-28T10:00:00.123+02:00",
    "2026-02-28T10:00:00-11:30",
    "2026-02-28T10:00:00"
  ])("accepts %s", (value) => {
    expect(datetimeSchema.safeParse(value).success).toBe(true);
  });

  test.each([
    "2026-02-28",
    "2026-02-30T10:00:00Z",
    "2026-02-28T25:00:00Z",
    "2026-02-28T10:00:00+24:00",
    "2026-02-28T10:00:00+05:99",
    "28.02.2026",
    ""
  ])("rejects %p", (value) => {
    expect(datetimeSchema.safeParse(value).success).toBe(false);
  });

  test("reports the datetime format in the message", () => {
    const result = datetimeSchema.safeParse("2026-02-28");
    expect(result.success).toBe(false);
    expect(result.error?.issues[0].message).toBe(
      "Must be an ISO 8601 datetime such as 2026-01-01T00:00:00Z."
    );
  });
});

describe("abbreviationSchema", () => {
  test.each(["E_Z_EVU", "G_M0", "A.b-c_1", "a".repeat(50)])("accepts %s", (value) => {
    expect(abbreviationSchema.safeParse(value).success).toBe(true);
  });

  test.each(["..", ".", "a,b", "a/b", "a b", "", "a".repeat(51)])("rejects %p", (value) => {
    expect(abbreviationSchema.safeParse(value).success).toBe(false);
  });
});

describe("ticketIdSchema", () => {
  test.each(["7", "123456", "9".repeat(20)])("accepts %s", (value) => {
    expect(ticketIdSchema.safeParse(value).success).toBe(true);
  });

  test.each(["", "../x", "12a", "1.5", "-1", "1 2", "9".repeat(21)])("rejects %p", (value) => {
    expect(ticketIdSchema.safeParse(value).success).toBe(false);
  });

  test("reports digits only", () => {
    expect(ticketIdSchema.safeParse("12a").error?.issues[0].message).toBe(
      "ticketId must contain digits only."
    );
  });
});

describe("isValidRange", () => {
  test("rejects from after to", () => {
    expect(isValidRange("2026-02-02", "2026-02-01")).toBe(false);
  });

  test("accepts from before to", () => {
    expect(isValidRange("2026-02-01", "2026-02-02")).toBe(true);
  });

  test("accepts equal bounds", () => {
    expect(isValidRange("2026-02-01", "2026-02-01")).toBe(true);
  });

  test("accepts a missing bound", () => {
    expect(isValidRange(undefined, "2026-02-01")).toBe(true);
    expect(isValidRange("2026-02-01", undefined)).toBe(true);
  });

  test("treats offset-less datetimes as UTC regardless of host timezone", () => {
    expect(isValidRange("2026-02-28", "2026-02-28T00:00:00")).toBe(true);
    expect(isValidRange("2026-02-28T00:00:01", "2026-02-28")).toBe(false);
  });
});

describe("idSchema / systemKeySchema", () => {
  test.each([idSchema(100), systemKeySchema])("rejects path-like ids", (schema) => {
    for (const value of ["..", ".", "a/b", "a b", "", "a".repeat(101), "a?b", "a%2Fb"]) {
      expect(schema.safeParse(value).success).toBe(false);
    }
  });

  test.each([idSchema(100), systemKeySchema])("accepts plain ids", (schema) => {
    for (const value of ["ABC123", "E_Z-1.2", "...a", "a.."]) {
      expect(schema.safeParse(value).success).toBe(true);
    }
  });
});

describe("resolution schemas", () => {
  test.each([
    [measurementResolutionSchema, "fifteen-minutes"],
    [measurementResolutionSchema, "year"],
    [satelliteResolutionSchema, "hour"],
    [bulkResolutionSchema, "thirty-minutes"]
  ])("accepts %#", (schema, value) => {
    expect(schema.safeParse(value).success).toBe(true);
  });

  test.each([
    [measurementResolutionSchema, "15min"],
    [satelliteResolutionSchema, "15min"],
    [satelliteResolutionSchema, "fifteen-minutes"],
    [bulkResolutionSchema, "month"],
    [bulkResolutionSchema, "15min"]
  ])("rejects %#", (schema, value) => {
    expect(schema.safeParse(value).success).toBe(false);
  });
});

describe("spanError", () => {
  const DAY = 86_400_000;
  const at = (ms: number) => new Date(Date.UTC(2026, 0, 1) + ms).toISOString();
  const from = at(0);

  test("interval allows 31 days and rejects 31 days plus one second", () => {
    expect(spanError(from, at(31 * DAY), MAX_SPAN.interval, "interval")).toBeNull();
    expect(spanError(from, at(31 * DAY + 1000), MAX_SPAN.interval, "interval")).toBe(
      'Invalid range: the maximum span for resolution "interval" is 31 days.'
    );
  });

  test("day allows 60 days and rejects 61 days", () => {
    expect(spanError(from, at(60 * DAY), MAX_SPAN.day, "day")).toBeNull();
    expect(spanError(from, at(61 * DAY), MAX_SPAN.day, "day")).toContain("60 days");
  });

  test("month limit is labelled 1 year", () => {
    expect(spanError(from, at(366 * DAY), MAX_SPAN.month, "month")).toBeNull();
    expect(spanError(from, at(367 * DAY), MAX_SPAN.month, "month")).toContain("1 year");
  });

  test("year has no limit", () => {
    expect(MAX_SPAN.year).toBeNull();
    expect(spanError(from, at(5000 * DAY), MAX_SPAN.year, "year")).toBeNull();
  });

  test("bulk allows 24 hours and rejects 24 hours plus one second", () => {
    expect(spanError(from, at(DAY), BULK_MAX_SPAN, "interval")).toBeNull();
    expect(spanError(from, at(DAY + 1000), BULK_MAX_SPAN, "interval")).toContain("24 hours");
  });

  test("treats offset-less datetimes as UTC", () => {
    expect(
      spanError("2026-03-28T00:00:00", "2026-03-29T00:00:00", BULK_MAX_SPAN, "interval")
    ).toBeNull();
  });
});

describe("forecast validation", () => {
  const DAY = 86_400_000;
  const HOUR = 3_600_000;
  const now = Date.UTC(2026, 0, 10);
  const at = (ms: number) => new Date(ms).toISOString();

  test("enums", () => {
    expect(forecastResolutionSchema.options).toEqual(["fifteen-minutes", "thirty-minutes", "hour"]);
    expect(forecastCategorySchema.options).toEqual(["dayAhead", "intraday", "intradayOptimized"]);
    expect(forecastResolutionSchema.safeParse("day").success).toBe(false);
  });

  test("pairError requires both or neither", () => {
    expect(pairError("2026-01-01", undefined)).toBe("Provide both from and to, or neither.");
    expect(pairError(undefined, "2026-01-01")).toBe("Provide both from and to, or neither.");
    expect(pairError(undefined, undefined)).toBeNull();
    expect(pairError("2026-01-01", "2026-01-02")).toBeNull();
  });

  test("span allows 31 days and rejects 31 days plus one second", () => {
    const from = now - 40 * DAY;
    expect(forecastWindowError(at(from), at(from + 31 * DAY), now)).toBeNull();
    expect(forecastWindowError(at(from), at(from + 31 * DAY + 1000), now)).toBe(
      "Invalid range: the maximum span for forecasts is 1 month."
    );
  });

  test("future limit allows now + 96 h and rejects one second more", () => {
    expect(forecastWindowError(at(now), at(now + 96 * HOUR), now)).toBeNull();
    expect(forecastWindowError(at(now), at(now + 96 * HOUR + 1000), now)).toBe(
      "Forecasts are limited to 96 hours into the future."
    );
  });

  test("does nothing without from and to, and defaults now to Date.now()", () => {
    expect(forecastWindowError(undefined, undefined, now)).toBeNull();
    expect(forecastWindowError(at(Date.now()), at(Date.now() + 200 * HOUR))).toBe(
      "Forecasts are limited to 96 hours into the future."
    );
  });
});
