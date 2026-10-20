export function parseResult(result) {
  const text = result.content?.find((part) => part.type === "text")?.text;
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export function resultItems(result) {
  const parsed = parseResult(result);
  if (Array.isArray(parsed)) return parsed;
  if (Array.isArray(parsed?.data)) return parsed.data;
  return parsed && typeof parsed === "object" ? [parsed] : [];
}

export function firstSystemKey(result) {
  const first = resultItems(result)[0];
  return first?.key ?? first?.systemKey;
}

export function firstDeviceId(result) {
  const first = resultItems(result)[0];
  return typeof first === "object" && first !== null
    ? first.id ?? first.deviceId
    : undefined;
}

export function firstAbbreviation(result) {
  const first = resultItems(result)[0];
  return typeof first === "string"
    ? first
    : first?.abbreviationId ?? first?.abbreviation ?? first?.id;
}

export function firstTicketId(result) {
  const first = resultItems(result)[0];
  const id = typeof first === "object" && first !== null ? first.id ?? first.ticketId : undefined;
  return /^\d{1,20}$/.test(String(id ?? "")) ? String(id) : undefined;
}

export function itemCount(result) {
  const parsed = parseResult(result);
  if (Array.isArray(parsed)) return parsed.length;
  if (Array.isArray(parsed?.data)) return parsed.data.length;
  return parsed && typeof parsed === "object" ? Object.keys(parsed).length : parsed === undefined ? 0 : 1;
}

export function isOptionalUnavailable(text) {
  return /Access denied|Resource not found/.test(text);
}
