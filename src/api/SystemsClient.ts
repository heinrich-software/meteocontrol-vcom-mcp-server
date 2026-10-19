import { BaseClient } from "./BaseClient";
import { CACHE_TTL_MS } from "./cacheTtl";
import { CallOptions } from "./types";

export class SystemsClient extends BaseClient {
  async getSystems(options: CallOptions = {}) {
    const response = await this._get(
      `/systems`,
      {},
      { cacheTtlMs: CACHE_TTL_MS.systems, signal: options.signal }
    );
    return response.data;
  }

  async getSystemDetails(params: { systemKey: string }, options: CallOptions = {}) {
    const response = await this._get(
      `/systems/${this.encode(params.systemKey)}`,
      {},
      { cacheTtlMs: CACHE_TTL_MS.systemDetails, signal: options.signal }
    );
    return response.data;
  }

  async getTechnicalData(systemKey: string, options: CallOptions = {}) {
    const response = await this._get(
      `/systems/${this.encode(systemKey)}/technical-data`,
      {},
      { cacheTtlMs: CACHE_TTL_MS.technicalData, signal: options.signal }
    );
    return response.data;
  }

  async getLastDataInput(systemKey: string, options: CallOptions = {}) {
    const response = await this._get(
      `/systems/${this.encode(systemKey)}/technical-data/last-data-input`,
      {},
      { signal: options.signal }
    );
    return response.data;
  }
}
