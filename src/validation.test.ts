import { dateSchema, idSchema, isValidRange, systemKeySchema } from "./validation";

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
