import { z } from "zod";

const DATE_REGEX =
  /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}):(\d{2})(?:\.\d{3})?(Z|[+-](\d{2}):(\d{2}))?)?$/;

/**
 * Offset-less datetimes are treated as UTC so results do not depend on the host timezone.
 * Date-only values are already parsed as UTC.
 */
function normalizeDate(value: string): string {
  const match = DATE_REGEX.exec(value);
  if (match?.[4] !== undefined && match[7] === undefined) return `${value}Z`;
  return value;
}

function isCalendarValid(value: string): boolean {
  const match = DATE_REGEX.exec(value);
  if (!match) return false;

  const [, year, month, day, hour, minute, second, , offsetHour, offsetMinute] = match;
  const y = Number(year);
  const m = Number(month);
  const d = Number(day);
  const date = new Date(Date.UTC(y, m - 1, d));
  const datePartValid =
    date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
  if (!datePartValid) return false;

  if (hour === undefined) return true;
  if (Number(hour) > 23 || Number(minute) > 59 || Number(second) > 59) return false;
  if (offsetHour !== undefined && (Number(offsetHour) > 23 || Number(offsetMinute) > 59)) {
    return false;
  }
  return !Number.isNaN(Date.parse(normalizeDate(value)));
}

export const dateSchema = z.string().refine(isCalendarValid, {
  message: "Date must be a valid calendar date in YYYY-MM-DD or ISO 8601 format"
});

function isDatetimeValid(value: string): boolean {
  return DATE_REGEX.exec(value)?.[4] !== undefined && isCalendarValid(value);
}

/**
 * Datetime only (`YYYY-MM-DDTHH:mm:ss`, optional milliseconds, optional `Z` or offset).
 * For parameters the VCOM API types as `datetime`, not `date | datetime`.
 */
export const datetimeSchema = z.string().refine(isDatetimeValid, {
  message: "Must be an ISO 8601 datetime such as 2026-01-01T00:00:00Z."
});

/**
 * True if either bound is missing or `from` is not after `to`.
 * Offset-less datetimes are interpreted as UTC.
 */
export function isValidRange(from?: string, to?: string): boolean {
  if (from === undefined || to === undefined) return true;
  return Date.parse(normalizeDate(from)) <= Date.parse(normalizeDate(to));
}

const ID_REGEX = /^(?!\.{1,2}$)[A-Za-z0-9._-]+$/;

/**
 * Identifier that ends up in a URL path. Letters, digits, `.`, `_` and `-` only;
 * `.` and `..` are rejected to prevent path traversal.
 */
export const idSchema = (maxLength: number) =>
  z
    .string()
    .min(1)
    .max(maxLength)
    .regex(ID_REGEX, "Only letters, digits, '.', '_' and '-' are allowed.");

/** Measurement abbreviation such as `E_Z_EVU`. It ends up in the URL path, so it follows the ID rule. */
export const abbreviationSchema = idSchema(50);

export const systemKeySchema = idSchema(100).describe("The unique key of the system.");

/** Numeric identifier (1-20 digits) that ends up in a URL path. */
export const numericIdSchema = (name: string) =>
  z.string().min(1).max(20).regex(/^\d+$/, `${name} must contain digits only.`);

export const ticketIdSchema = numericIdSchema("ticketId").describe("The numeric ID of the ticket.");

export const ticketDesignationSchema = z
  .string()
  .min(1)
  .max(255)
  .describe("VCOM designation (title) of the ticket (1-255 characters).");

export const ticketDescriptionSchema = z
  .string()
  .max(5000)
  .describe("VCOM description of the ticket (max 5000 characters).");

export const ticketSummarySchema = z
  .string()
  .max(5000)
  .describe("VCOM summary of the ticket (max 5000 characters).");

export const ticketPrioritySchema = z
  .enum(["low", "normal", "high", "urgent"])
  .describe("Ticket priority: low, normal, high or urgent.");

export const ticketSeveritySchema = z
  .enum(["normal", "high", "critical"])
  .describe("Ticket severity: normal, high or critical.");

export const ticketWriteStatusSchema = z
  .enum(["open", "closed", "assigned", "inProgress"])
  .describe("Ticket status: open, closed, assigned or inProgress.");

export const ticketFilterStatusSchema = z
  .string()
  .min(1)
  .max(50)
  .regex(/^[^\p{Cc},]+$/u, "Status must not contain commas or control characters.")
  .describe("Ticket status. Known values: open, closed, deleted, assigned, inProgress.");

export const uniqueFilter = <T extends string>(schema: z.ZodType<T>, max: number) =>
  z
    .array(schema)
    .min(1)
    .max(max)
    .refine((values) => new Set(values).size === values.length, {
      message: "Filter values must be unique."
    });

export const ticketAssigneeSchema = z
  .string()
  .min(1)
  .max(100)
  .describe("Username of the person assigned to the ticket (max 100 characters).");

export const ticketCauseSchema = z
  .string()
  .min(1)
  .max(255)
  .describe("Ticket cause (max 255 characters). Must be a cause known to VCOM.");

export const ticketIncludeInReportsSchema = z
  .enum(["no", "detail", "summary"])
  .describe("Report inclusion: no, detail or summary.");

export const ticketFieldServiceSchema = z
  .boolean()
  .describe("Whether the ticket requires a field service visit.");

export const measurementResolutionSchema = z.enum([
  "interval",
  "fifteen-minutes",
  "thirty-minutes",
  "hour",
  "day",
  "month",
  "year"
]);

export const satelliteResolutionSchema = z.enum(["interval", "hour", "day", "month", "year"]);

export const forecastResolutionSchema = z.enum(["fifteen-minutes", "thirty-minutes", "hour"]);

export const forecastCategorySchema = z.enum(["dayAhead", "intraday", "intradayOptimized"]);

export const bulkResolutionSchema = z.enum([
  "minute",
  "interval",
  "fifteen-minutes",
  "thirty-minutes",
  "hour",
  "day"
]);

export const deviceTypeSchema = z.enum([
  "inverters",
  "sensors",
  "meters",
  "statuses",
  "stringboxes",
  "trackers",
  "batteries",
  "power-plant-controllers"
]);

export type DeviceType = z.infer<typeof deviceTypeSchema>;

export const deviceResolutionSchema = z.enum([
  "minute",
  "interval",
  "fifteen-minutes",
  "thirty-minutes",
  "hour",
  "day",
  "month",
  "year"
]);

export const deviceBulkResolutionSchema = z.enum([
  "minute",
  "interval",
  "fifteen-minutes",
  "thirty-minutes",
  "hour",
  "day"
]);

export const calculationResolutionSchema = z.enum(["day", "month", "year"]);

export const simulationResolutionSchema = z.enum(["interval", "day", "month", "year"]);

export const inverterPrResolutionSchema = z.enum(["day", "month"]);

export const savingsResolutionSchema = z.enum(["day", "month", "year"]);

/** Date only (`YYYY-MM-DD`), calendar-validated. */
export const dateOnlySchema = z
  .string()
  .refine((value) => /^\d{4}-\d{2}-\d{2}$/.test(value) && isCalendarValid(value), {
    message: "Must be a date in YYYY-MM-DD format."
  });

export const deviceIdsSchema = z.array(idSchema(100)).min(1).max(10);

export const abbreviationsPerCallSchema = z.array(abbreviationSchema).min(1).max(5);

const DAY_MS = 86_400_000;

type SpanLimit = {
  ms: number;
  label: string;
  /** True when a coarser resolution cannot lift the limit (bulk, status). */
  splitOnly?: boolean;
};

/** Maximum from/to span per resolution; `null` means unlimited. */
export const MAX_SPAN: Record<string, SpanLimit | null> = {
  minute: { ms: DAY_MS, label: "1 day" },
  interval: { ms: 31 * DAY_MS, label: "31 days" },
  "fifteen-minutes": { ms: 31 * DAY_MS, label: "31 days" },
  "thirty-minutes": { ms: 31 * DAY_MS, label: "31 days" },
  hour: { ms: 31 * DAY_MS, label: "31 days" },
  day: { ms: 60 * DAY_MS, label: "60 days" },
  month: { ms: 366 * DAY_MS, label: "1 year" },
  year: null
};

export const BULK_MAX_SPAN: SpanLimit = { ms: DAY_MS, label: "24 hours", splitOnly: true };

export const STATUS_MAX_SPAN: SpanLimit = { ms: DAY_MS, label: "24 hours", splitOnly: true };

/**
 * Returns an error message if the from/to span exceeds `limit`, otherwise null.
 * Set `canCoarsen` to false when the tool offers no coarser resolution to suggest.
 * Offset-less datetimes are interpreted as UTC.
 */
export function spanError(
  from: string,
  to: string,
  limit: SpanLimit | null,
  resolution: string,
  canCoarsen = true
): string | null {
  if (limit === null) return null;
  const span = Date.parse(normalizeDate(to)) - Date.parse(normalizeDate(from));
  if (span <= limit.ms) return null;
  const hint =
    limit.splitOnly || !canCoarsen
      ? "Split the range."
      : "Split the range or use a coarser resolution.";
  return `Invalid range: the maximum span for resolution "${resolution}" is ${limit.label}. ${hint}`;
}

const FORECAST_MAX_SPAN: SpanLimit = { ms: 31 * DAY_MS, label: "1 month" };
const FORECAST_MAX_FUTURE_MS = 96 * 3_600_000;

export function pairError(from?: string, to?: string): string | null {
  if ((from === undefined) === (to === undefined)) return null;
  return "Provide both from and to, or neither.";
}

/**
 * Returns an error message if the forecast window exceeds 1 month or reaches more
 * than 96 hours past `now`, otherwise null. Offset-less datetimes are interpreted as UTC.
 */
export function forecastWindowError(
  from?: string,
  to?: string,
  now: number = Date.now()
): string | null {
  if (from === undefined || to === undefined) return null;
  if (spanError(from, to, FORECAST_MAX_SPAN, "forecast")) {
    return `Invalid range: the maximum span for forecasts is ${FORECAST_MAX_SPAN.label}. Split the range.`;
  }
  if (Date.parse(normalizeDate(to)) > now + FORECAST_MAX_FUTURE_MS) {
    return "Forecasts are limited to 96 hours into the future. Choose an end time within 96 hours from now.";
  }
  return null;
}
