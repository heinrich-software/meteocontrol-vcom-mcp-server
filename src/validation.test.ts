import { CACHE_TTL_MS } from "./api/cacheTtl";
import {
  BULK_MAX_SPAN,
  MAX_SPAN,
  STATUS_MAX_SPAN,
  abbreviationSchema,
  abbreviationsPerCallSchema,
  bulkResolutionSchema,
  calculationResolutionSchema,
  dateOnlySchema,
  dateSchema,
  datetimeSchema,
  deviceBulkResolutionSchema,
  deviceIdsSchema,
  deviceResolutionSchema,
  deviceTypeSchema,
  forecastCategorySchema,
  forecastResolutionSchema,
  forecastWindowError,
  idSchema,
  inverterPrResolutionSchema,
  isValidRange,
  measurementResolutionSchema,
  numericIdSchema,
  pairError,
  satelliteResolutionSchema,
  savingsResolutionSchema,
  simulationResolutionSchema,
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
    [bulkResolutionSchema, "thirty-minutes"],
    [bulkResolutionSchema, "minute"]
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
      'Invalid range: the maximum span for resolution "interval" is 31 days. Split the range or use a coarser resolution.'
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
      "Invalid range: the maximum span for forecasts is 1 month. Split the range."
    );
  });

  test("future limit allows now + 96 h and rejects one second more", () => {
    expect(forecastWindowError(at(now), at(now + 96 * HOUR), now)).toBeNull();
    expect(forecastWindowError(at(now), at(now + 96 * HOUR + 1000), now)).toBe(
      "Forecasts are limited to 96 hours into the future. Choose an end time within 96 hours from now."
    );
  });

  test("does nothing without from and to, and defaults now to Date.now()", () => {
    expect(forecastWindowError(undefined, undefined, now)).toBeNull();
    expect(forecastWindowError(at(Date.now()), at(Date.now() + 200 * HOUR))).toBe(
      "Forecasts are limited to 96 hours into the future. Choose an end time within 96 hours from now."
    );
  });
});

describe("device and analytics schemas", () => {
  test.each([
    ["deviceTypeSchema", deviceTypeSchema, "power-plant-controllers", "inverter"],
    ["deviceResolutionSchema", deviceResolutionSchema, "minute", "week"],
    ["deviceBulkResolutionSchema", deviceBulkResolutionSchema, "day", "month"],
    ["calculationResolutionSchema", calculationResolutionSchema, "year", "hour"],
    ["simulationResolutionSchema", simulationResolutionSchema, "interval", "hour"],
    ["inverterPrResolutionSchema", inverterPrResolutionSchema, "month", "year"],
    ["savingsResolutionSchema", savingsResolutionSchema, "month", "interval"]
  ])("%s accepts and rejects values", (_name, schema, good, bad) => {
    expect(schema.safeParse(good).success).toBe(true);
    expect(schema.safeParse(bad).success).toBe(false);
  });

  test("deviceTypeSchema lists all eight device types", () => {
    expect(deviceTypeSchema.options).toEqual([
      "inverters",
      "sensors",
      "meters",
      "statuses",
      "stringboxes",
      "trackers",
      "batteries",
      "power-plant-controllers"
    ]);
  });

  test("split-only limits omit the coarser-resolution hint", () => {
    const from = "2026-01-01T00:00:00Z";
    expect(spanError(from, "2026-01-02T00:00:01Z", BULK_MAX_SPAN, "interval")).toBe(
      'Invalid range: the maximum span for resolution "interval" is 24 hours. Split the range.'
    );
  });

  test("canCoarsen false drops the coarser-resolution hint", () => {
    expect(spanError("2026-01-01", "2028-01-01", MAX_SPAN.month, "month", false)).toBe(
      'Invalid range: the maximum span for resolution "month" is 1 year. Split the range.'
    );
  });

  test("minute span allows 1 day and rejects one second more", () => {
    const from = "2026-01-01T00:00:00Z";
    expect(spanError(from, "2026-01-02T00:00:00Z", MAX_SPAN.minute, "minute")).toBeNull();
    expect(spanError(from, "2026-01-02T00:00:01Z", MAX_SPAN.minute, "minute")).toBe(
      'Invalid range: the maximum span for resolution "minute" is 1 day. Split the range or use a coarser resolution.'
    );
  });

  test("STATUS_MAX_SPAN is 24 hours", () => {
    expect(STATUS_MAX_SPAN).toEqual({ ms: 86_400_000, label: "24 hours", splitOnly: true });
  });

  test("dateOnlySchema accepts calendar dates only", () => {
    expect(dateOnlySchema.safeParse("2026-02-28").success).toBe(true);
    expect(dateOnlySchema.safeParse("2026-02-30").success).toBe(false);
    const result = dateOnlySchema.safeParse("2026-02-28T00:00:00Z");
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe("Must be a date in YYYY-MM-DD format.");
  });

  test("numericIdSchema accepts digits and names the field in its error", () => {
    const schema = numericIdSchema("campaignId");
    expect(schema.safeParse("123").success).toBe(true);
    expect(schema.safeParse("1".repeat(20)).success).toBe(true);
    expect(schema.safeParse("1".repeat(21)).success).toBe(false);
    expect(schema.safeParse("").success).toBe(false);
    const result = schema.safeParse("12a");
    expect(result.error?.issues[0]?.message).toBe("campaignId must contain digits only.");
  });

  test("deviceIdsSchema allows 1 to 10 IDs", () => {
    const ids = (n: number) => Array.from({ length: n }, (_, i) => `d${i}`);
    expect(deviceIdsSchema.safeParse(ids(10)).success).toBe(true);
    expect(deviceIdsSchema.safeParse(ids(11)).success).toBe(false);
    expect(deviceIdsSchema.safeParse([]).success).toBe(false);
    expect(deviceIdsSchema.safeParse(["../x"]).success).toBe(false);
  });

  test("abbreviationsPerCallSchema allows 1 to 5 abbreviations", () => {
    const abbrs = (n: number) => Array.from({ length: n }, (_, i) => `E_${i}`);
    expect(abbreviationsPerCallSchema.safeParse(abbrs(5)).success).toBe(true);
    expect(abbreviationsPerCallSchema.safeParse(abbrs(6)).success).toBe(false);
    expect(abbreviationsPerCallSchema.safeParse([]).success).toBe(false);
  });

  test("CACHE_TTL_MS has the new domain entries", () => {
    expect(CACHE_TTL_MS).toMatchObject({
      devices: 3_600_000,
      deviceAbbreviations: 86_400_000,
      calculationAbbreviations: 86_400_000,
      portfolioAbbreviations: 86_400_000,
      ticketCauses: 86_400_000,
      kpiTargets: 3_600_000
    });
  });
});
