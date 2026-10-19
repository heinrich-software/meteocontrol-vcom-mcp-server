import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer } from "../server";
import { QuotaExhaustedError } from "../api/HttpSession";
import { VcomClient } from "../api/vcomClient";
import { Logger } from "../utils/logger";

const CALL_OPTIONS = { signal: expect.any(AbortSignal) };

async function setup(mockClient: Partial<VcomClient>, enableWriteTools = false) {
  const logger = new Logger({ level: "error", enableAudit: false });
  const server = createServer(mockClient as VcomClient, logger, { enableWriteTools });
  const client = new Client({ name: "test", version: "0.0.0" });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(st), client.connect(ct)]);
  return client;
}

const textOf = (result: Record<string, unknown>) =>
  (result.content as Array<{ text: string }>)[0].text;

const httpError = (status: number) => Object.assign(new Error("http"), { response: { status } });

function mockTicketClient() {
  const calls: string[] = [];
  const track = <T>(name: string, value: T) =>
    jest.fn().mockImplementation(async () => {
      calls.push(name);
      return value;
    });
  return {
    calls,
    getTicket: track("ticket", { id: "123", designation: "Ticket #123" }),
    getTicketComments: track("comments", [{ commentId: 101, comment: "text" }]),
    getTicketHistory: track("history", [{ action: "created" }]),
    getTicketOutage: track("outage", { startedAt: "2026-01-01T00:00:00+00:00" }),
    getTicketYieldLosses: track("yieldLosses", { model: "reference-system", result: 69.32 })
  };
}

describe("ticket detail tools", () => {
  let consoleErrorSpy: jest.SpyInstance;

  beforeEach(() => {
    process.env.METEOCONTROL_API_KEY = "test-key";
    process.env.METEOCONTROL_USERNAME = "test-user";
    process.env.METEOCONTROL_PASSWORD = "test-pass";
    consoleErrorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    consoleErrorSpy.mockRestore();
  });

  describe("get_ticket", () => {
    it("returns only the ticket without include", async () => {
      const mock = mockTicketClient();
      const client = await setup(mock);

      const result = await client.callTool({ name: "get_ticket", arguments: { ticketId: "123" } });

      expect(result.isError).toBeFalsy();
      expect(JSON.parse(textOf(result))).toEqual({
        ticket: { id: "123", designation: "Ticket #123" }
      });
      expect(mock.getTicket).toHaveBeenCalledWith("123", CALL_OPTIONS);
      expect(mock.calls).toEqual(["ticket"]);
    });

    it("requests include parts one after another in the given order", async () => {
      const mock = mockTicketClient();
      const client = await setup(mock);

      const result = await client.callTool({
        name: "get_ticket",
        arguments: { ticketId: "123", include: ["yieldLosses", "comments", "outage", "history"] }
      });

      expect(result.isError).toBeFalsy();
      expect(mock.calls).toEqual(["ticket", "yieldLosses", "comments", "outage", "history"]);
      expect(mock.getTicketComments).toHaveBeenCalledWith("123", CALL_OPTIONS);
      expect(mock.getTicketHistory).toHaveBeenCalledWith("123", CALL_OPTIONS);
      expect(mock.getTicketOutage).toHaveBeenCalledWith("123", CALL_OPTIONS);
      expect(mock.getTicketYieldLosses).toHaveBeenCalledWith("123", CALL_OPTIONS);
      expect(JSON.parse(textOf(result))).toEqual({
        ticket: { id: "123", designation: "Ticket #123" },
        comments: [{ commentId: 101, comment: "text" }],
        history: [{ action: "created" }],
        outage: { startedAt: "2026-01-01T00:00:00+00:00" },
        yieldLosses: { model: "reference-system", result: 69.32 }
      });
    });

    it("requests repeated include values only once", async () => {
      const mock = mockTicketClient();
      const client = await setup(mock);

      await client.callTool({
        name: "get_ticket",
        arguments: { ticketId: "123", include: ["comments", "comments"] }
      });

      expect(mock.getTicketComments).toHaveBeenCalledTimes(1);
    });

    it("returns null for an include part that answers 404", async () => {
      const mock = mockTicketClient();
      mock.getTicketOutage.mockRejectedValue(httpError(404));
      const client = await setup(mock);

      const result = await client.callTool({
        name: "get_ticket",
        arguments: { ticketId: "123", include: ["outage", "comments"] }
      });

      expect(result.isError).toBeFalsy();
      const body = JSON.parse(textOf(result));
      expect(body.outage).toBeNull();
      expect(body.comments).toEqual([{ commentId: 101, comment: "text" }]);
    });

    it("fails the whole call when an include part answers 500", async () => {
      const mock = mockTicketClient();
      mock.getTicketComments.mockRejectedValue(httpError(500));
      const client = await setup(mock);

      const result = await client.callTool({
        name: "get_ticket",
        arguments: { ticketId: "123", include: ["comments", "history"] }
      });

      expect(result.isError).toBe(true);
      expect(textOf(result)).toContain("get_ticket");
      expect(mock.getTicketHistory).not.toHaveBeenCalled();
    });

    it("fails the whole call when an include part exhausts the quota", async () => {
      const mock = mockTicketClient();
      mock.getTicketHistory.mockRejectedValue(new QuotaExhaustedError("quota"));
      const client = await setup(mock);

      const result = await client.callTool({
        name: "get_ticket",
        arguments: { ticketId: "123", include: ["history"] }
      });

      expect(result.isError).toBe(true);
      expect(textOf(result)).toContain("quota");
    });

    it("fails the call when the ticket itself answers 404", async () => {
      const mock = mockTicketClient();
      mock.getTicket.mockRejectedValue(httpError(404));
      const client = await setup(mock);

      const result = await client.callTool({
        name: "get_ticket",
        arguments: { ticketId: "123", include: ["comments"] }
      });

      expect(result.isError).toBe(true);
      expect(mock.getTicketComments).not.toHaveBeenCalled();
    });

    it.each([
      ["a non-numeric ticket ID", { ticketId: "12a" }],
      ["a path-like ticket ID", { ticketId: "../1" }],
      ["an unknown include value", { ticketId: "1", include: ["attachments"] }]
    ])("rejects %s", async (_label, args) => {
      const mock = mockTicketClient();
      const client = await setup(mock);

      const result = await client.callTool({ name: "get_ticket", arguments: args });

      expect(result.isError).toBe(true);
      expect(mock.getTicket).not.toHaveBeenCalled();
    });

    it("reports missing credentials before any request", async () => {
      delete process.env.METEOCONTROL_API_KEY;
      const mock = mockTicketClient();
      const client = await setup(mock);

      const result = await client.callTool({ name: "get_ticket", arguments: { ticketId: "1" } });

      expect(result.isError).toBe(true);
      expect(textOf(result)).toContain("METEOCONTROL_API_KEY");
      expect(mock.getTicket).not.toHaveBeenCalled();
    });

    it("documents contents, ID sources and unchanged VCOM texts", async () => {
      const client = await setup({});
      const { tools } = await client.listTools();
      const description = tools.find((tool) => tool.name === "get_ticket")?.description ?? "";

      expect(description).toContain("comments");
      expect(description).toContain("yield-loss");
      expect(description).toContain("get_tickets");
      expect(description).toContain("get_alarms");
      expect(description).toContain("unchanged");
    });
  });

  describe("get_ticket_causes", () => {
    it("returns the cause list", async () => {
      const getTicketCauses = jest.fn().mockResolvedValue(["Unknown", "Inverter"]);
      const client = await setup({ getTicketCauses });

      const result = await client.callTool({ name: "get_ticket_causes", arguments: {} });

      expect(result.isError).toBeFalsy();
      expect(JSON.parse(textOf(result))).toEqual(["Unknown", "Inverter"]);
      expect(getTicketCauses).toHaveBeenCalledWith(CALL_OPTIONS);
    });

    it("reports missing credentials before any request", async () => {
      delete process.env.METEOCONTROL_USERNAME;
      const getTicketCauses = jest.fn();
      const client = await setup({ getTicketCauses });

      const result = await client.callTool({ name: "get_ticket_causes", arguments: {} });

      expect(result.isError).toBe(true);
      expect(getTicketCauses).not.toHaveBeenCalled();
    });

    it("maps API errors to a tool error", async () => {
      const getTicketCauses = jest.fn().mockRejectedValue(httpError(500));
      const client = await setup({ getTicketCauses });

      const result = await client.callTool({ name: "get_ticket_causes", arguments: {} });

      expect(result.isError).toBe(true);
      expect(textOf(result)).toContain("get_ticket_causes");
    });
  });

  it("points the cause field of the write tools to get_ticket_causes", async () => {
    const client = await setup({}, true);
    const { tools } = await client.listTools();

    for (const name of ["create_ticket", "update_ticket"]) {
      const schema = tools.find((tool) => tool.name === name)?.inputSchema as unknown as {
        properties: { cause: { description: string } };
      };
      expect(schema.properties.cause.description).toContain(
        "Use get_ticket_causes for valid values."
      );
    }
  });
});
