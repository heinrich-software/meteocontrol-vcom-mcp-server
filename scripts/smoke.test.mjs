import test from "node:test";
import assert from "node:assert/strict";
import {
  firstAbbreviation,
  firstDeviceId,
  firstSystemKey,
  firstTicketId,
  isOptionalUnavailable,
  itemCount
} from "./smoke-utils.mjs";

const result = (data) => ({ content: [{ type: "text", text: JSON.stringify({ data }) }] });

test("smoke discovers IDs only from returned records", () => {
  assert.equal(firstSystemKey(result([{ key: "SYS-1" }])), "SYS-1");
  assert.equal(firstDeviceId(result([{ id: "INV.1" }])), "INV.1");
  assert.equal(firstAbbreviation(result(["P_AC"])), "P_AC");
  assert.equal(firstTicketId(result([{ id: 4711 }])), "4711");
  assert.equal(firstTicketId(result([{ id: "not-numeric" }])), undefined);
  assert.equal(firstDeviceId(result([])), undefined);
});

test("smoke counts records and recognizes only optional 403/404 text", () => {
  assert.equal(itemCount(result([1, 2])), 2);
  assert.equal(isOptionalUnavailable("Access denied - feature unavailable"), true);
  assert.equal(isOptionalUnavailable("Resource not found"), true);
  assert.equal(isOptionalUnavailable("Network error"), false);
});
