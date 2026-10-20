import test from "node:test";
import assert from "node:assert/strict";
import { runSmoke } from "./smoke.mjs";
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

test("runner executes with an injected offline MCP client and fails mandatory calls", async () => {
  const calls = [];
  const client = {
    async listTools() {
      return { tools: [{ name: "get_systems" }] };
    },
    async callTool({ name }) {
      calls.push(name);
      if (name === "get_current_time")
        return { isError: true, content: [{ type: "text", text: "Network error" }] };
      return { content: [{ type: "text", text: JSON.stringify({ data: [] }) }] };
    },
    async close() {}
  };
  const originalLog = console.log;
  const originalError = console.error;
  console.log = () => {};
  console.error = () => {};
  try {
    assert.equal(await runSmoke({ client }), true);
    assert.ok(calls.includes("get_current_time"));
    assert.ok(calls.includes("get_systems"));
  } finally {
    console.log = originalLog;
    console.error = originalError;
  }
});

test("runner skips optional access-denied results without failing", async () => {
  const logs = [];
  const client = {
    async listTools() {
      return { tools: [] };
    },
    async callTool({ name }) {
      if (name === "get_systems") {
        return { content: [{ type: "text", text: JSON.stringify({ data: [{ key: "SYS-1" }] }) }] };
      }
      if (name === "get_system_details") {
        return { isError: true, content: [{ type: "text", text: "Access denied (403)" }] };
      }
      return { content: [{ type: "text", text: JSON.stringify({ data: [] }) }] };
    },
    async close() {}
  };
  const originalLog = console.log;
  console.log = (message) => logs.push(message);
  try {
    assert.equal(await runSmoke({ client }), false);
    assert.ok(logs.includes("get_system_details: skipped, feature not available"));
  } finally {
    console.log = originalLog;
  }
});
