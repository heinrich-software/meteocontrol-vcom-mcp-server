import { MAX_TOOL_RESPONSE_CHARS, capText } from "./toolResult";

describe("capText", () => {
  test("returns short text unchanged", () => {
    expect(capText("abc")).toBe("abc");
  });

  test("does not split a surrogate pair at the cut", () => {
    const text = "a".repeat(MAX_TOOL_RESPONSE_CHARS - 1) + "\u{1F600}" + "b".repeat(10);
    const capped = capText(text);
    const note = capped.indexOf("\n\n[Truncated");
    const lastCode = capped.charCodeAt(note - 1);
    expect(lastCode >= 0xd800 && lastCode <= 0xdbff).toBe(false);
    expect(note).toBe(MAX_TOOL_RESPONSE_CHARS - 1);
  });
});
