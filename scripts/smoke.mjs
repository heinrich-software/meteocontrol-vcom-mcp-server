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

  for (const name of ["get_current_time", "get_systems", "get_abbreviations"]) {
    const result = await client.callTool({ name, arguments: {} });
    const status = result.isError ? "error" : "ok";
    console.log(`${name}: ${status}, items: ${result.isError ? 0 : countItems(result)}`);
    if (result.isError) failed = true;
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
