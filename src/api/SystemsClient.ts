import { BaseClient } from "./BaseClient";
import { CACHE_TTL_MS } from "./cacheTtl";

export class SystemsClient extends BaseClient {
  async getSystems() {
    const response = await this._get(`/systems`, {}, { cacheTtlMs: CACHE_TTL_MS.systems });
    return response.data;
  }

  async getAbbreviations() {
    const response = await this._get(`/systems/abbreviations`);
    return response.data;
  }

  async getSystemDetails(params: { systemKey: string }) {
    const response = await this._get(
      `/systems/${this.encode(params.systemKey)}`,
      {},
      { cacheTtlMs: CACHE_TTL_MS.systemDetails }
    );
    return response.data;
  }

  async getSystemObject(systemKey: string) {
    const response = await this._get(`/systems/${this.encode(systemKey)}`);
    return response.data;
  }

  async getTechnicalData(systemKey: string) {
    const response = await this._get(
      `/systems/${this.encode(systemKey)}/technical-data`,
      {},
      { cacheTtlMs: CACHE_TTL_MS.technicalData }
    );
    return response.data;
  }

  async getLastDataInput(systemKey: string) {
    const response = await this._get(
      `/systems/${this.encode(systemKey)}/technical-data/last-data-input`
    );
    return response.data;
  }
}
