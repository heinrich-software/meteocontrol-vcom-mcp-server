// Read-only live smoke check against the built server (dist/index.js).
// Prints only counts and status, never API payloads. Not run in CI.
import { fileURLToPath } from "node:url";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const REQUIRED_ENV = ["METEOCONTROL_API_KEY", "METEOCONTROL_USERNAME", "METEOCONTROL_PASSWORD"];
const missing = REQUIRED_ENV.filter((name) => !process.env[name]);
if (missing.length > 0) {
  console.error(`Smoke check needs these environment variables: ${missing.join(", ")}`);
  process.exit(1);
}

const serverPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../dist/index.js");

function countItems(result) {
  const text = result.content?.find((part) => part.type === "text")?.text;
  if (!text) return 0;
  try {
    const parsed = JSON.parse(text);
    if (Array.isArray(parsed)) return parsed.length;
    if (Array.isArray(parsed?.data)) return parsed.data.length;
    return parsed && typeof parsed === "object" ? Object.keys(parsed).length : 1;
  } catch {
    return 1;
  }
}

function firstSystemKey(result) {
  const text = result.content?.find((part) => part.type === "text")?.text;
  try {
    const parsed = JSON.parse(text ?? "");
    const systems = Array.isArray(parsed) ? parsed : parsed?.data;
    return Array.isArray(systems) ? systems[0]?.key : undefined;
  } catch {
    return undefined;
  }
}

const transport = new StdioClientTransport({
  command: process.execPath,
  args: [serverPath],
  env: { ...process.env }
});
const client = new Client({ name: "vcom-smoke", version: "1.1.0" });

let failed = false;
try {
  await client.connect(transport);
  const { tools } = await client.listTools();
  console.log(`tools: ${tools.length}`);

  // Optional features answer 403 (not in the plan) or 404 (no such data): not a failure.
  const SKIPPED_MARKERS = ["Access denied", "Resource not found"];

  async function runCall(name, args, { optional = false } = {}) {
    const result = await client.callTool({ name, arguments: args });
    if (!result.isError) {
      console.log(`${name}: ok, items: ${countItems(result)}`);
      return result;
    }
    const text = result.content?.find((part) => part.type === "text")?.text ?? "";
    if (optional && SKIPPED_MARKERS.some((marker) => text.includes(marker))) {
      console.log(`${name}: skipped, feature not available`);
      return undefined;
    }
    console.log(`${name}: error, items: 0`);
    failed = true;
    return undefined;
  }

  await runCall("get_current_time", {});
  const systems = await runCall("get_systems", {});
  const systemKey = systems ? firstSystemKey(systems) : undefined;

  if (systemKey) {
    await runCall("get_abbreviations", { systemKey });
    await runCall("get_devices", { systemKey, deviceType: "inverters" }, { optional: true });
  } else {
    console.log("get_abbreviations: skipped, no system available");
    console.log("get_devices: skipped, no system available");
  }
  await runCall("get_ticket_causes", {}, { optional: true });
} catch (error) {
  console.error(
    `Smoke check failed: ${error instanceof Error ? error.constructor.name : "unknown error"}`
  );
  failed = true;
} finally {
  await client.close().catch(() => undefined);
}

process.exit(failed ? 1 : 0);
