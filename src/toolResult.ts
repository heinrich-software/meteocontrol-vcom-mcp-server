export const MAX_TOOL_RESPONSE_CHARS = 200_000;

const TRUNCATION_NOTE = `\n\n[Truncated: response exceeded ${MAX_TOOL_RESPONSE_CHARS} characters. Narrow the date range or request fewer measurement types.]`;

/**
 * Caps text at MAX_TOOL_RESPONSE_CHARS and appends a truncation note.
 */
export function capText(text: string): string {
  if (text.length <= MAX_TOOL_RESPONSE_CHARS) return text;
  const lastCode = text.charCodeAt(MAX_TOOL_RESPONSE_CHARS - 1);
  const isHighSurrogate = lastCode >= 0xd800 && lastCode <= 0xdbff;
  const end = isHighSurrogate ? MAX_TOOL_RESPONSE_CHARS - 1 : MAX_TOOL_RESPONSE_CHARS;
  return text.slice(0, end) + TRUNCATION_NOTE;
}

/**
 * Serializes data as pretty JSON, capped at MAX_TOOL_RESPONSE_CHARS.
 */
export function jsonResult(data: unknown): { content: [{ type: "text"; text: string }] } {
  return { content: [{ type: "text", text: capText(JSON.stringify(data, null, 2) ?? "null") }] };
}

/**
 * Serializes data for an MCP resource. Truncated content is no longer valid JSON,
 * so it is served as text/plain.
 */
export function resourceContent(data: unknown): { text: string; mimeType: string } {
  const json = JSON.stringify(data, null, 2) ?? "null";
  const text = capText(json);
  return { text, mimeType: text === json ? "application/json" : "text/plain" };
}
