import { BaseClient } from "./BaseClient";

export class TicketsClient extends BaseClient {
  async getTickets(params: { systemKey?: string; status?: string; limit?: number }) {
    const response = await this._get(`/tickets`, {
      systemKey: params.systemKey,
      status: params.status,
      limit: params.limit
    });
    return response.data;
  }

  async createTicket(params: {
    systemKey: string;
    title: string;
    description: string;
    priority?: string;
  }) {
    const response = await this._post(`/tickets`, params);
    return response.data;
  }

  async updateTicket(params: {
    ticketId: string;
    status?: string;
    title?: string;
    description?: string;
  }) {
    const path = `/tickets/${this.encode(params.ticketId)}`;
    const { ticketId: _ticketId, ...updateFields } = params;
    const response = await this._patch(path, updateFields);
    return response.data;
  }

  async getVirtualMeters(systemKey: string) {
    const response = await this._get(`/systems/${this.encode(systemKey)}/virtual-meters`);
    return response.data;
  }

  async getVirtualMeter(systemKey: string, deviceId: string) {
    const response = await this._get(
      `/systems/${this.encode(systemKey)}/virtual-meters/${this.encode(deviceId)}`
    );
    return response.data;
  }

  async getVirtualMeterReadings(params: {
    systemKey: string;
    deviceId: string;
    from?: string;
    to?: string;
    type?: "all" | "auto" | "manual";
  }) {
    const path = `/systems/${this.encode(params.systemKey)}/virtual-meters/${this.encode(params.deviceId)}/readings`;
    const response = await this._get(path, {
      from: params.from,
      to: params.to,
      type: params.type
    });
    return response.data;
  }
}
