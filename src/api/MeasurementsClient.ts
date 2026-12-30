import { BaseClient } from "./BaseClient";
import { CACHE_TTL_MS } from "./cacheTtl";
import { CallOptions, MeasurementPoint, MeasurementResponse } from "./types";

function toNumericValue(raw: unknown): number | null {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (trimmed === "") return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

export type MeasurementSource = "basics" | "calculations";

const MAX_ABBREVIATIONS_PER_REQUEST = 5;

function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size));
  return chunks;
}

export class MeasurementsClient extends BaseClient {
  async getMeasurements(
    params: {
      systemKey: string;
      startDate: string;
      endDate: string;
      measurementType: string[];
      resolution?: string;
      source?: MeasurementSource;
    },
    options: CallOptions = {}
  ): Promise<{ measurements: MeasurementPoint[] }> {
    const types = [...new Set(params.measurementType)];
    const segment = params.source ?? "basics";
    const path = (ids: string[]) =>
      `/systems/${this.encode(params.systemKey)}/${segment}/abbreviations/${ids.map(this.encode).join(",")}/measurements`;

    // Sequential, so a failing chunk (e.g. an exhausted quota) stops further requests.
    const responses = [];
    for (const ids of chunk(types, MAX_ABBREVIATIONS_PER_REQUEST)) {
      responses.push(
        await this._get<MeasurementResponse>(
          path(ids),
          { from: params.startDate, to: params.endDate, resolution: params.resolution },
          { signal: options.signal }
        )
      );
    }

    const byType = new Map<string, unknown>();
    for (const response of responses) {
      const data = response.data?.data;
      if (!data || typeof data !== "object") continue;
      for (const [type, points] of Object.entries(data)) byType.set(type, points);
    }

    const measurements: MeasurementPoint[] = [];
    for (const type of types) {
      const points = byType.get(type);
      if (!Array.isArray(points)) continue;
      for (const point of points as Array<{ timestamp: string; value: unknown } | null>) {
        if (!point || typeof point !== "object") continue;
        measurements.push({
          timestamp: point.timestamp,
          type,
          value: toNumericValue(point.value),
          systemKey: params.systemKey
        });
      }
    }
    return { measurements };
  }

  async getBulkMeasurements(
    params: {
      systemKey: string;
      from: string;
      to: string;
      resolution?: string;
      abbreviations?: string[];
      deviceIds?: string[];
    },
    options: CallOptions = {}
  ) {
    const path = `/systems/${this.encode(params.systemKey)}/bulk/measurements`;
    const response = await this._get(
      path,
      {
        from: params.from,
        to: params.to,
        resolution: params.resolution,
        abbreviations: params.abbreviations?.join(","),
        deviceIds: params.deviceIds?.join(",")
      },
      { signal: options.signal }
    );
    return response.data;
  }

  async getBasicsAbbreviations(systemKey: string, options: CallOptions = {}) {
    const response = await this._get(
      `/systems/${this.encode(systemKey)}/basics/abbreviations`,
      {},
      { cacheTtlMs: CACHE_TTL_MS.abbreviations, signal: options.signal }
    );
    return response.data;
  }

  async getCalculationAbbreviations(systemKey: string, options: CallOptions = {}) {
    const response = await this._get(
      `/systems/${this.encode(systemKey)}/calculations/abbreviations`,
      {},
      { cacheTtlMs: CACHE_TTL_MS.calculationAbbreviations, signal: options.signal }
    );
    return response.data;
  }

  async getSatelliteIrradiance(
    params: { systemKey: string; from: string; to: string; resolution?: string },
    options: CallOptions = {}
  ) {
    const path = `/systems/${this.encode(params.systemKey)}/satellite/irradiance`;
    const response = await this._get(
      path,
      { from: params.from, to: params.to, resolution: params.resolution },
      { signal: options.signal }
    );
    return response.data;
  }

  async getForecast(
    params: {
      systemKey: string;
      from?: string;
      to?: string;
      format?: string;
      resolution?: string;
      timezone?: string;
      category?: string;
    },
    options: CallOptions = {}
  ) {
    const path = `/systems/${this.encode(params.systemKey)}/forecasts/forecast`;
    const response = await this._get(
      path,
      {
        from: params.from,
        to: params.to,
        format: params.format ?? "json",
        resolution: params.resolution,
        timezone: params.timezone,
        category: params.category
      },
      { signal: options.signal }
    );
    return response.data;
  }
}
