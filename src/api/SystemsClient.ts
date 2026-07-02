import { BaseClient } from "./BaseClient";

export class SystemsClient extends BaseClient {
  async getSystems() {
    const response = await this._get(`/systems`);
    return response.data;
  }

  async getAbbreviations() {
    const response = await this._get(`/systems/abbreviations`);
    return response.data;
  }

  async getSystemDetails(params: { systemKey: string }) {
    const response = await this._get(`/systems/${this.encode(params.systemKey)}`);
    return response.data;
  }

  async getSystemObject(systemKey: string) {
    const response = await this._get(`/systems/${this.encode(systemKey)}`);
    return response.data;
  }

  async getTechnicalData(systemKey: string) {
    const response = await this._get(`/systems/${this.encode(systemKey)}/technical-data`);
    return response.data;
  }

  async getLastDataInput(systemKey: string) {
    const response = await this._get(
      `/systems/${this.encode(systemKey)}/technical-data/last-data-input`
    );
    return response.data;
  }
}
