import { BaseClient } from "./BaseClient";
import { CACHE_TTL_MS } from "./cacheTtl";
import { CallOptions } from "./types";
import { omitUndefined } from "../utils/omitUndefined";

export class PortfolioClient extends BaseClient {
  async getPortfolioAbbreviations(options: CallOptions = {}) {
    const response = await this._get(
      "/systems/abbreviations",
      {},
      { cacheTtlMs: CACHE_TTL_MS.portfolioAbbreviations, signal: options.signal }
    );
    return response.data;
  }

  async getPortfolioMeasurements(
    params: { abbreviations: string[]; from: string; to: string; resolution?: string },
    options: CallOptions = {}
  ) {
    const ids = params.abbreviations.map(this.encode).join(",");
    const response = await this._get(
      `/systems/abbreviations/${ids}/measurements`,
      omitUndefined({ from: params.from, to: params.to, resolution: params.resolution }),
      { signal: options.signal }
    );
    return response.data;
  }
}
