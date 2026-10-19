import { BaseClient } from "./BaseClient";
import { CACHE_TTL_MS } from "./cacheTtl";
import { CallOptions } from "./types";
import { omitUndefined } from "../utils/omitUndefined";
import type { DeviceType } from "../validation";

export class DevicesClient extends BaseClient {
  async getDevices(systemKey: string, type: DeviceType, options: CallOptions = {}) {
    const response = await this._get(
      this.devicesPath(systemKey, type),
      {},
      { cacheTtlMs: CACHE_TTL_MS.devices, signal: options.signal }
    );
    return response.data;
  }

  async getDevice(
    systemKey: string,
    type: DeviceType,
    deviceId: string,
    options: CallOptions = {}
  ) {
    const response = await this._get(
      `${this.devicesPath(systemKey, type)}/${this.encode(deviceId)}`,
      {},
      { cacheTtlMs: CACHE_TTL_MS.devices, signal: options.signal }
    );
    return response.data;
  }

  async getDeviceAbbreviations(
    systemKey: string,
    type: DeviceType,
    deviceId: string,
    options: CallOptions = {}
  ) {
    const response = await this._get(
      `${this.devicesPath(systemKey, type)}/${this.encode(deviceId)}/abbreviations`,
      {},
      { cacheTtlMs: CACHE_TTL_MS.deviceAbbreviations, signal: options.signal }
    );
    return response.data;
  }

  async getDeviceMeasurements(
    params: {
      systemKey: string;
      type: DeviceType;
      deviceIds: string[];
      abbreviations: string[];
      from: string;
      to: string;
      resolution?: string;
    },
    options: CallOptions = {}
  ) {
    const ids = params.deviceIds.map(this.encode).join(",");
    const abbreviations = params.abbreviations.map(this.encode).join(",");
    const response = await this._get(
      `${this.devicesPath(params.systemKey, params.type)}/${ids}/abbreviations/${abbreviations}/measurements`,
      omitUndefined({ from: params.from, to: params.to, resolution: params.resolution }),
      { signal: options.signal }
    );
    return response.data;
  }

  async getDeviceBulkMeasurements(
    params: {
      systemKey: string;
      type: DeviceType;
      from: string;
      to: string;
      resolution?: string;
      deviceIds?: string[];
      abbreviations?: string[];
    },
    options: CallOptions = {}
  ) {
    const response = await this._get(
      `${this.devicesPath(params.systemKey, params.type)}/bulk/measurements`,
      omitUndefined({
        from: params.from,
        to: params.to,
        resolution: params.resolution,
        deviceIds: params.deviceIds?.join(","),
        abbreviations: params.abbreviations?.join(",")
      }),
      { signal: options.signal }
    );
    return response.data;
  }

  private devicesPath(systemKey: string, type: DeviceType): string {
    return `/systems/${this.encode(systemKey)}/${type}`;
  }
}
