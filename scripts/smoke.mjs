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
const client = new Client({ name: "vcom-smoke", version: "1.0.0" });

let failed = false;
try {
  await client.connect(transport);
  const { tools } = await client.listTools();
  console.log(`tools: ${tools.length}`);

  const calls = [
    { name: "get_current_time", arguments: {} },
    { name: "get_systems", arguments: {} }
  ];
  let systemKey;
  for (const { name, arguments: args } of calls) {
    const result = await client.callTool({ name, arguments: args });
    const status = result.isError ? "error" : "ok";
    console.log(`${name}: ${status}, items: ${result.isError ? 0 : countItems(result)}`);
    if (result.isError) failed = true;
    if (name === "get_systems" && !result.isError) systemKey = firstSystemKey(result);
  }

  if (systemKey) {
    const result = await client.callTool({ name: "get_abbreviations", arguments: { systemKey } });
    const status = result.isError ? "error" : "ok";
    console.log(`get_abbreviations: ${status}, items: ${result.isError ? 0 : countItems(result)}`);
    if (result.isError) failed = true;
  } else {
    console.log("get_abbreviations: skipped, no system available");
  }
} catch (error) {
  console.error(
    `Smoke check failed: ${error instanceof Error ? error.constructor.name : "unknown error"}`
  );
  failed = true;
} finally {
  await client.close().catch(() => undefined);
}

process.exit(failed ? 1 : 0);
