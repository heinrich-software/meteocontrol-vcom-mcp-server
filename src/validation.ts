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

// Accepts YYYY-MM-DD or ISO 8601, with calendar validation
export const dateSchema = z.string().refine(isCalendarValid, {
  message: "Date must be a valid calendar date in YYYY-MM-DD or ISO 8601 format"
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

export const systemKeySchema = idSchema(100).describe("The unique key of the system.");

export const limitSchema = z
  .number()
  .int()
  .min(1)
  .max(1000)
  .optional()
  .describe("Max number of items to return (1-1000).");

export const hoursIntoFutureSchema = z
  .number()
  .int()
  .min(0)
  .max(168)
  .optional()
  .describe("Hours into the future to forecast (0-168).");

export const ticketTitleSchema = z
  .string()
  .min(1)
  .max(255)
  .describe("Title of the ticket (1-255 characters).");

export const ticketDescriptionSchema = z
  .string()
  .min(1)
  .max(5000)
  .describe("Detailed description of the issue (1-5000 characters).");

export const ticketStatusSchema = z
  .string()
  .max(50)
  .optional()
  .describe("Ticket status (e.g., 'open', 'closed').");

export const prioritySchema = z
  .enum(["low", "normal", "high", "critical"])
  .optional()
  .describe("Priority level.");

export const resolutionSchema = z
  .enum(["15min", "hour", "day", "month", "year"])
  .optional()
  .describe("Data resolution.");
