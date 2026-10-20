import { BaseClient } from "./BaseClient";
import { CACHE_TTL_MS } from "./cacheTtl";
import { CallOptions } from "./types";
import { omitUndefined } from "../utils/omitUndefined";

export class AnalyticsClient extends BaseClient {
  async getSimulation(
    params: {
      systemKey: string;
      from: string;
      to: string;
      resolution?: string;
      considerPowerControl?: boolean;
    },
    options: CallOptions = {}
  ) {
    const response = await this._get(
      `/systems/${this.encode(params.systemKey)}/calculations/simulation`,
      omitUndefined({
        from: params.from,
        to: params.to,
        resolution: params.resolution,
        considerPowerControl: params.considerPowerControl
      }),
      { signal: options.signal }
    );
    return response.data;
  }

  async getInverterPr(
    params: {
      systemKey: string;
      from: string;
      to: string;
      deviceIds: string[];
      resolution?: string;
    },
    options: CallOptions = {}
  ) {
    const response = await this._get(
      `/systems/${this.encode(params.systemKey)}/inverters/pr`,
      omitUndefined({
        from: params.from,
        to: params.to,
        deviceIds: params.deviceIds.join(","),
        resolution: params.resolution
      }),
      { signal: options.signal }
    );
    return response.data;
  }

  async getKpiTargets(
    params: { systemKey: string; kind: "pr" | "availability" },
    options: CallOptions = {}
  ) {
    const response = await this._get(
      `/systems/${this.encode(params.systemKey)}/kpi-targets/${params.kind}`,
      {},
      { cacheTtlMs: CACHE_TTL_MS.kpiTargets, signal: options.signal }
    );
    return response.data;
  }

  async getEnvironmentalSavings(
    params: {
      systemKey: string;
      kind: "co2" | "tree";
      from?: string;
      to?: string;
      resolution?: string;
    },
    options: CallOptions = {}
  ) {
    const response = await this._get(
      `/systems/${this.encode(params.systemKey)}/environmental-savings/${params.kind}`,
      omitUndefined({ from: params.from, to: params.to, resolution: params.resolution }),
      { signal: options.signal }
    );
    return response.data;
  }

  async getYieldProjection(
    params: { systemKey: string; kind: "forecast" | "alternative"; from: string; to: string },
    options: CallOptions = {}
  ) {
    const segment = params.kind === "forecast" ? "yield" : "alternative-yield";
    const response = await this._get(
      `/systems/${this.encode(params.systemKey)}/forecasts/${segment}/specific-energy`,
      { from: params.from, to: params.to },
      { signal: options.signal }
    );
    return response.data;
  }
}
