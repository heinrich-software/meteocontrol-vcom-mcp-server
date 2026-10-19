import { omitUndefined } from "../utils/omitUndefined";
import { BaseClient } from "./BaseClient";
import { CACHE_TTL_MS } from "./cacheTtl";
import { CallOptions } from "./types";

export interface TicketFilters {
  systemKey?: string;
  status?: string[];
  priority?: string[];
  severity?: string[];
  assignee?: string;
  createdFrom?: string;
  createdTo?: string;
  lastChangedFrom?: string;
  lastChangedTo?: string;
}

interface TicketWritableFields {
  designation?: string;
  description?: string;
  summary?: string;
  priority?: string;
  status?: string;
  assignee?: string;
  cause?: string;
  includeInReports?: string;
  fieldService?: boolean;
}

export interface TicketCreateBody extends TicketWritableFields {
  systemKey: string;
  designation: string;
  createdAt: string;
}

export interface TicketUpdateBody extends TicketWritableFields {
  rectifiedAt?: string;
}

export class TicketsClient extends BaseClient {
  async getTickets(params: TicketFilters, options: CallOptions = {}) {
    const response = await this._get(
      `/tickets`,
      {
        systemKey: params.systemKey,
        status: params.status?.join(","),
        priority: params.priority?.join(","),
        severity: params.severity?.join(","),
        assignee: params.assignee,
        "createdAt[from]": params.createdFrom,
        "createdAt[to]": params.createdTo,
        "lastChangedAt[from]": params.lastChangedFrom,
        "lastChangedAt[to]": params.lastChangedTo
      },
      { signal: options.signal }
    );
    return response.data;
  }

  async createTicket(params: TicketCreateBody, options: CallOptions = {}) {
    const response = await this._post(
      `/tickets`,
      { ...omitUndefined(params) },
      { signal: options.signal }
    );
    return response.data;
  }

  async updateTicket(params: TicketUpdateBody & { ticketId: string }, options: CallOptions = {}) {
    const { ticketId, ...fields } = params;
    const response = await this._patch(
      `/tickets/${this.encode(ticketId)}`,
      { ...omitUndefined(fields) },
      { signal: options.signal }
    );
    return response.data;
  }

  async getTicket(ticketId: string, options: CallOptions = {}) {
    return this.getTicketPart(ticketId, "", options);
  }

  async getTicketComments(ticketId: string, options: CallOptions = {}) {
    return this.getTicketPart(ticketId, "/comments", options);
  }

  async getTicketHistory(ticketId: string, options: CallOptions = {}) {
    return this.getTicketPart(ticketId, "/histories", options);
  }

  async getTicketOutage(ticketId: string, options: CallOptions = {}) {
    return this.getTicketPart(ticketId, "/outage", options);
  }

  async getTicketYieldLosses(ticketId: string, options: CallOptions = {}) {
    return this.getTicketPart(ticketId, "/yield-losses", options);
  }

  async getTicketCauses(options: CallOptions = {}) {
    const response = await this._get(
      "/tickets/causes",
      {},
      { cacheTtlMs: CACHE_TTL_MS.ticketCauses, signal: options.signal }
    );
    return response.data;
  }

  private async getTicketPart(ticketId: string, suffix: string, options: CallOptions) {
    const response = await this._get(
      `/tickets/${this.encode(ticketId)}${suffix}`,
      {},
      { signal: options.signal }
    );
    return response.data;
  }

  async getVirtualMeters(systemKey: string, options: CallOptions = {}) {
    const response = await this._get(
      `/systems/${this.encode(systemKey)}/virtual-meters`,
      {},
      { signal: options.signal }
    );
    return response.data;
  }

  async getVirtualMeterReadings(
    params: {
      systemKey: string;
      deviceId: string;
      from?: string;
      to?: string;
      type?: "all" | "auto" | "manual";
    },
    options: CallOptions = {}
  ) {
    const path = `/systems/${this.encode(params.systemKey)}/virtual-meters/${this.encode(params.deviceId)}/readings`;
    const response = await this._get(
      path,
      { from: params.from, to: params.to, type: params.type },
      { signal: options.signal }
    );
    return response.data;
  }
}
