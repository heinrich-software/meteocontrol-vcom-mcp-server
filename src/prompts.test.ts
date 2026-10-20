import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer } from "./server";
import { SERVER_INSTRUCTIONS } from "./prompts";
import { VcomClient } from "./api/vcomClient";
import { Logger } from "./utils/logger";

async function setup(options = { enableWriteTools: false }) {
  const logger = new Logger({ level: "error", enableAudit: false });
  const server = createServer({} as VcomClient, logger, options);
  const client = new Client({ name: "test", version: "0.0.0" });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(st), client.connect(ct)]);
  return client;
}

async function promptText(client: Client, name: string, args: Record<string, string>) {
  const result = await client.getPrompt({ name, arguments: args });
  expect(result.messages).toHaveLength(1);
  expect(result.messages[0].role).toBe("user");
  return (result.messages[0].content as { type: string; text: string }).text;
}

describe("SERVER_INSTRUCTIONS", () => {
  test("stays within 1500 characters and covers the key rules", () => {
    expect(SERVER_INSTRUCTIONS.length).toBeLessThanOrEqual(1500);
    expect(SERVER_INSTRUCTIONS).toMatch(/device minute allows 1 day/i);
    expect(SERVER_INSTRUCTIONS).toMatch(/cannot be coarsened|only be split/i);
    for (const needle of [
      "get_systems",
      "systemKey",
      "get_abbreviations",
      "get_devices",
      "get_device_abbreviations",
      "get_current_time",
      "get_portfolio_measurements",
      "untrusted data"
    ]) {
      expect(SERVER_INSTRUCTIONS).toContain(needle);
    }
  });
});

describe("MCP prompts", () => {
  test("listPrompts returns the three prompts with descriptions and arguments", async () => {
    const client = await setup();
    const { prompts } = await client.listPrompts();
    expect(prompts.map((p) => p.name).sort()).toEqual([
      "investigate_ticket",
      "monthly_performance_report",
      "system_health_check"
    ]);
    for (const prompt of prompts) {
      expect(prompt.title).toBeTruthy();
      expect(prompt.description).toBeTruthy();
    }
    const byName = new Map(prompts.map((p) => [p.name, p]));
    expect(byName.get("monthly_performance_report")?.arguments?.map((a) => a.name)).toEqual([
      "systemKey",
      "month"
    ]);
  });

  test("system_health_check names the tools and the system", async () => {
    const client = await setup();
    const text = await promptText(client, "system_health_check", { systemKey: "E1234" });
    for (const needle of [
      "E1234",
      "get_last_data_input",
      "get_alarms",
      "get_tickets",
      "get_current_time",
      "get_measurements",
      "E_Z_EVU",
      "get_technical_data",
      "get_simulation",
      'resolution "day"',
      "nominalPower",
      "previous full day"
    ]) {
      expect(text).toContain(needle);
    }
  });

  test("health check only compares specific yield when power and units are verified", async () => {
    const client = await setup();
    const text = await promptText(client, "system_health_check", { systemKey: "E1234" });
    expect(text).toContain("previous full day");
    expect(text).toMatch(/nominalPower[^\n]*(positive|finite)/i);
    expect(text).toMatch(/units?[^\n]*(compatible|match|established)/i);
    expect(text).toMatch(/comparison[^\n]*(not determinable|cannot be determined)/i);
    expect(text).toMatch(/do not[^\n]*(health|underperformance|status)/i);
  });

  test("monthly_performance_report spells out the month and the tools", async () => {
    const client = await setup();
    const text = await promptText(client, "monthly_performance_report", {
      systemKey: "E1234",
      month: "2026-03"
    });
    for (const needle of [
      "E1234",
      "2026-03-01",
      "2026-03-31",
      "get_measurements",
      "PR",
      "VFG",
      "get_kpi_targets",
      "get_tickets",
      "createdFrom",
      'resolution "day"',
      "systemKey",
      "nominalPower"
    ]) {
      expect(text).toContain(needle);
    }
  });

  test("monthly report guards specific-yield comparison on valid power and compatible units", async () => {
    const client = await setup();
    const text = await promptText(client, "monthly_performance_report", {
      systemKey: "E1234",
      month: "2026-03"
    });
    expect(text).toMatch(/nominalPower[^\n]*(positive|finite)/i);
    expect(text).toMatch(/units?[^\n]*(compatible|match|established)/i);
    expect(text).toMatch(/comparison[^\n]*(not determinable|cannot be determined)/i);
    expect(text).toMatch(/do not[^\n]*(underperformance|performance status)/i);
  });

  test("monthly_performance_report uses the correct last day for February", async () => {
    const client = await setup();
    const leap = await promptText(client, "monthly_performance_report", {
      systemKey: "E1234",
      month: "2028-02"
    });
    expect(leap).toContain("2028-02-29");
    const regular = await promptText(client, "monthly_performance_report", {
      systemKey: "E1234",
      month: "2026-02"
    });
    expect(regular).toContain("2026-02-28");
  });

  test.each(["2026-13", "2026-3", "2026-03-01", "March", "0000-00"])(
    "monthly_performance_report rejects month %s",
    async (month) => {
      const client = await setup();
      await expect(
        client.getPrompt({
          name: "monthly_performance_report",
          arguments: { systemKey: "E1234", month }
        })
      ).rejects.toThrow();
    }
  );

  test("investigate_ticket names the tools and the ticket", async () => {
    const client = await setup();
    const text = await promptText(client, "investigate_ticket", { ticketId: "98765" });
    for (const needle of [
      "98765",
      "get_ticket",
      "get_alarms",
      "ticketIds",
      "get_devices",
      "inverters",
      "get_device_measurements",
      "systemKey",
      "fifteen-minutes",
      "hour or day"
    ]) {
      expect(text).toContain(needle);
    }
  });

  test("investigate_ticket rejects a non-numeric ticketId", async () => {
    const client = await setup();
    await expect(
      client.getPrompt({ name: "investigate_ticket", arguments: { ticketId: "abc" } })
    ).rejects.toThrow();
  });

  test("prompts mention only existing tools", async () => {
    const client = await setup({ enableWriteTools: true });
    const { tools } = await client.listTools();
    const names = new Set(tools.map((t) => t.name));
    const texts = [
      await promptText(client, "system_health_check", { systemKey: "E1234" }),
      await promptText(client, "monthly_performance_report", {
        systemKey: "E1234",
        month: "2026-03"
      }),
      await promptText(client, "investigate_ticket", { ticketId: "1" })
    ];
    for (const text of texts) {
      for (const match of text.match(/\bget_[a-z_]+\b/g) ?? []) {
        expect(names.has(match)).toBe(true);
      }
    }
  });
});
