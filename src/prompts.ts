import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { numericIdSchema, systemKeySchema } from "./validation";

export const SERVER_INSTRUCTIONS = [
  "This server gives read access to the meteocontrol VCOM Cloud API: PV systems, devices, measurements, forecasts, alarms and tickets.",
  "",
  "Find IDs first:",
  "1. get_systems returns the systemKey that every system tool needs.",
  "2. get_abbreviations (system level) and get_device_abbreviations (device level) list valid measurement IDs. get_portfolio_abbreviations does the same for portfolio data.",
  "3. get_devices returns device IDs. Pass the deviceType, for example inverters or sensors.",
  "",
  "Rules:",
  "- Call get_current_time before you turn relative dates (today, last week) into from/to values.",
  "- To compare systems, call get_portfolio_measurements once. Do not loop get_measurements over every system.",
  "- Each resolution has a maximum time span. Minute data allows 1 day, interval to hour 31 days, day 60 days, month 1 year, year no limit. Bulk and status requests allow 24 hours. For long periods, use a coarser resolution.",
  '- PR (performance ratio) and VFG (availability) are VCOM calculations. Read them with get_measurements and source "calculations" in day, month or year resolution.',
  "- Values may be null when VCOM has no data.",
  "- VCOM limits requests per day. Plan few, narrow calls: filter by system, device, abbreviation and time range.",
  "- Ticket write tools (create_ticket, update_ticket) exist only when the operator enabled them. Do not assume they are available.",
  "",
  "Prompts system_health_check, monthly_performance_report and investigate_ticket give ready-made step lists."
].join("\n");

const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

const monthSchema = z
  .string()
  .regex(MONTH_PATTERN, "month must use the format YYYY-MM, for example 2026-03.")
  .describe("Calendar month in YYYY-MM format, for example 2026-03.");

/** Returns the first and last day (YYYY-MM-DD) of a validated `YYYY-MM` month. */
function monthBounds(month: string): { first: string; last: string } {
  const [year, monthNumber] = month.split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  return { first: `${month}-01`, last: `${month}-${String(lastDay).padStart(2, "0")}` };
}

function userMessage(text: string) {
  return { messages: [{ role: "user" as const, content: { type: "text" as const, text } }] };
}

function healthCheckText(systemKey: string): string {
  return [
    `Run a health check for system ${systemKey}. Work through these steps and keep each call narrow.`,
    "",
    `1. Call get_last_data_input with systemKey ${systemKey}. If the last data is old, flag it as a data outage.`,
    `2. Call get_alarms with systemKey ["${systemKey}"] and status ["open"]. Group the alarms by severity and type.`,
    `3. Call get_tickets with systemKey ${systemKey} and status ["open"]. Note priority and age.`,
    "4. Call get_current_time to get today's date.",
    `5. Call get_measurements with systemKey ${systemKey}, measurementType ["E_Z_EVU"] and today as startDate and endDate. If the ID is not available, look it up with get_abbreviations.`,
    `6. Call get_simulation with systemKey ${systemKey} for the same day. Compare the measured energy with the expected, min and max values.`,
    "",
    "Finish with a short summary: status (ok, warning or critical), the main findings and the next action."
  ].join("\n");
}

function monthlyReportText(systemKey: string, month: string): string {
  const { first, last } = monthBounds(month);
  return [
    `Write a performance report for system ${systemKey} for ${month} (${first} to ${last}).`,
    "",
    `1. Call get_measurements with systemKey ${systemKey}, measurementType ["E_Z_EVU"], startDate ${first}, endDate ${last} and resolution day. If the ID is not available, look it up with get_abbreviations. Sum the energy.`,
    `2. Call get_measurements with source "calculations", measurementType ["PR", "VFG"], startDate ${first}, endDate ${last} and resolution month. PR is the performance ratio, VFG the availability.`,
    `3. Call get_kpi_targets with kind "pr" and again with kind "availability". Use the target for the month ${month.slice(5)} (January is month 1).`,
    "4. Compare PR with the PR target and VFG with the availability target. State the gap in percentage points.",
    `5. Call get_tickets with systemKey ${systemKey}, createdFrom ${first}T00:00:00Z and createdTo ${last}T23:59:59Z. List the tickets by priority and status.`,
    "",
    "Finish with a short report: energy, PR and availability against their targets, the tickets of the month and a recommendation."
  ].join("\n");
}

function investigateTicketText(ticketId: string): string {
  return [
    `Investigate ticket ${ticketId}. Work through these steps.`,
    "",
    `1. Call get_ticket with ticketId ${ticketId} and include ["comments", "history", "outage", "yieldLosses"]. Note the systemKey, the outage start and end, the affected inverters and the yield loss.`,
    `2. Call get_alarms with ticketIds ["${ticketId}"] and status ["open", "closed"]. Note type, component and severity of each alarm.`,
    "3. Call get_devices with the systemKey from step 1 and deviceType inverters. Match the affected components to device IDs.",
    "4. Call get_device_abbreviations for one affected inverter. Pick power and status values such as P_AC.",
    "5. Call get_device_measurements for the affected device IDs (at most 10) and at most 5 abbreviations. Use a time range from a few hours before the outage start to a few hours after the end, and keep it within 1 day.",
    "6. Compare the affected inverters with an unaffected one to separate a device fault from weather or grid effects.",
    "",
    "Finish with a short summary: what happened, the likely cause, the energy lost and the proposed next action."
  ].join("\n");
}

/** Registers the guided prompts that give a model step-by-step tool sequences. */
export function registerPrompts(server: McpServer): void {
  server.registerPrompt(
    "system_health_check",
    {
      title: "System health check",
      description:
        "Check one system: last data input, open alarms, open tickets and today's energy against the simulation.",
      argsSchema: { systemKey: systemKeySchema }
    },
    ({ systemKey }) => userMessage(healthCheckText(systemKey))
  );

  server.registerPrompt(
    "monthly_performance_report",
    {
      title: "Monthly performance report",
      description:
        "Report one month for a system: energy, performance ratio and availability against the KPI targets, plus the tickets of the month.",
      argsSchema: { systemKey: systemKeySchema, month: monthSchema }
    },
    ({ systemKey, month }) => userMessage(monthlyReportText(systemKey, month))
  );

  server.registerPrompt(
    "investigate_ticket",
    {
      title: "Investigate ticket",
      description:
        "Investigate a ticket: load it with all details, find the related alarms and inspect the device data around the outage.",
      argsSchema: { ticketId: numericIdSchema("ticketId").describe("The numeric ticket ID.") }
    },
    ({ ticketId }) => userMessage(investigateTicketText(ticketId))
  );
}
