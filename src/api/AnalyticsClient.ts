import { BaseClient } from "./BaseClient";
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
}
