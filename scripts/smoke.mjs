// Read-only live smoke check against the built server (dist/index.js).
// Importing this module has no live-call side effects.
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const { version: PACKAGE_VERSION } = createRequire(import.meta.url)("../package.json");
import {
  firstAbbreviation,
  firstDeviceId,
  firstSystemKey,
  firstTicketId,
  isOptionalUnavailable,
  itemCount
} from "./smoke-utils.mjs";

export async function runSmoke({ client: injectedClient } = {}) {
  let client = injectedClient;
  const REQUIRED_ENV = ["METEOCONTROL_API_KEY", "METEOCONTROL_USERNAME", "METEOCONTROL_PASSWORD"];
  const missing = REQUIRED_ENV.filter((name) => !process.env[name]);
  if (!client && missing.length > 0) {
    throw new Error(`Smoke check needs these environment variables: ${missing.join(", ")}`);
  }

  if (!client) {
    const serverPath = path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      "../dist/index.js"
    );
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [serverPath],
      env: { ...process.env }
    });
    client = new Client({ name: "vcom-smoke", version: PACKAGE_VERSION });
    await client.connect(transport);
  }
  const previousDay = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  let failed = false;

  try {
    const { tools } = await client.listTools();
    console.log(`tools: ${tools.length}`);

    async function runCall(name, args, { optional = false } = {}) {
      const result = await client.callTool({ name, arguments: args });
      if (!result.isError) {
        console.log(`${name}: ok, items: ${itemCount(result)}`);
        return result;
      }
      const text = result.content?.find((part) => part.type === "text")?.text ?? "";
      if (optional && isOptionalUnavailable(text)) {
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

    if (!systemKey) {
      console.log("system-scoped checks: skipped, no discovered system key");
    } else {
      await runCall("get_system_details", { systemKey }, { optional: true });
      await runCall("get_technical_data", { systemKey }, { optional: true });
      await runCall("get_abbreviations", { systemKey }, { optional: true });
      await runCall(
        "get_simulation",
        {
          systemKey,
          from: previousDay,
          to: previousDay,
          resolution: "day"
        },
        { optional: true }
      );
      await runCall("get_kpi_targets", { systemKey, kind: "pr" }, { optional: true });
      await runCall("get_environmental_savings", { systemKey, kind: "co2" }, { optional: true });
      await runCall("get_alarms", { systemKey: [systemKey], status: ["open"] }, { optional: true });
      const tickets = await runCall(
        "get_tickets",
        { systemKey, status: ["open"] },
        { optional: true }
      );
      const ticketId = tickets ? firstTicketId(tickets) : undefined;
      if (ticketId) await runCall("get_ticket", { ticketId }, { optional: true });
      else console.log("get_ticket: skipped, no numeric ticket ID returned");

      const devices = await runCall(
        "get_devices",
        { systemKey, deviceType: "inverters" },
        { optional: true }
      );
      const deviceId = devices ? firstDeviceId(devices) : undefined;
      if (deviceId) {
        const abbreviations = await runCall(
          "get_device_abbreviations",
          {
            systemKey,
            deviceType: "inverters",
            deviceId
          },
          { optional: true }
        );
        const abbreviation = abbreviations ? firstAbbreviation(abbreviations) : undefined;
        if (abbreviation) {
          await runCall(
            "get_device_measurements",
            {
              systemKey,
              deviceType: "inverters",
              deviceIds: [deviceId],
              abbreviations: [abbreviation],
              from: previousDay,
              to: previousDay,
              resolution: "day"
            },
            { optional: true }
          );
        } else console.log("get_device_measurements: skipped, no abbreviation returned");
      } else console.log("device detail checks: skipped, no discovered device ID");
    }

    const portfolioAbbreviations = await runCall(
      "get_portfolio_abbreviations",
      {},
      { optional: true }
    );
    const portfolioAbbreviation = portfolioAbbreviations
      ? firstAbbreviation(portfolioAbbreviations)
      : undefined;
    if (portfolioAbbreviation) {
      await runCall(
        "get_portfolio_measurements",
        {
          abbreviations: [portfolioAbbreviation],
          from: previousDay,
          to: previousDay,
          resolution: "day"
        },
        { optional: true }
      );
    } else console.log("get_portfolio_measurements: skipped, no abbreviation returned");
    await runCall("get_ticket_causes", {}, { optional: true });
  } catch (error) {
    console.error(
      `Smoke check failed: ${error instanceof Error ? error.constructor.name : "unknown error"}`
    );
    failed = true;
  } finally {
    await client.close().catch(() => undefined);
  }
  return failed;
}

export function smokeExitCode(failed) {
  return failed ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  runSmoke()
    .then((failed) => process.exit(smokeExitCode(failed)))
    .catch((error) => {
      console.error(
        `Smoke check failed: ${error instanceof Error ? error.constructor.name : "unknown error"}`
      );
      process.exit(1);
    });
}
