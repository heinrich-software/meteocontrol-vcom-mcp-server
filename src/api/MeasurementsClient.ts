import { BaseClient } from "./BaseClient";
import { CACHE_TTL_MS } from "./cacheTtl";
import { MeasurementPoint, MeasurementResponse } from "./types";

function toNumericValue(raw: unknown): number | null {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  if (typeof raw !== "string" || raw.trim() === "") return null;
  const parsed = Number.parseFloat(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

const MAX_ABBREVIATIONS_PER_REQUEST = 5;

function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size));
  return chunks;
}

export class MeasurementsClient extends BaseClient {
  async getAbbreviationMeasurements(params: {
    abbreviationIds: string[];
    from: string;
    to: string;
    resolution?: "day" | "month" | "year";
  }) {
    const path = `/systems/abbreviations/${params.abbreviationIds.map(this.encode).join(",")}/measurements`;
    const response = await this._get(path, {
      from: params.from,
      to: params.to,
      resolution: params.resolution
    });
    return response.data;
  }

  async getMeasurements(params: {
    systemKey: string;
    startDate: string;
    endDate: string;
    measurementType: string[];
    resolution?: string;
  }): Promise<{ measurements: MeasurementPoint[] }> {
    const types = [...new Set(params.measurementType)];
    const path = (ids: string[]) =>
      `/systems/${this.encode(params.systemKey)}/basics/abbreviations/${ids.map(this.encode).join(",")}/measurements`;

    // Requests are queued and throttled by HttpSession
    const responses = await Promise.all(
      chunk(types, MAX_ABBREVIATIONS_PER_REQUEST).map((ids) =>
        this._get<MeasurementResponse>(path(ids), {
          from: params.startDate,
          to: params.endDate,
          resolution: params.resolution
        })
      )
    );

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
      for (const point of points as Array<{ timestamp: string; value: unknown }>) {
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

  async getBulkMeasurements(params: {
    systemKey: string;
    from: string;
    to: string;
    resolution?: string;
    abbreviations?: string[];
    deviceIds?: string[];
  }) {
    const path = `/systems/${this.encode(params.systemKey)}/bulk/measurements`;
    const response = await this._get(path, {
      from: params.from,
      to: params.to,
      resolution: params.resolution,
      abbreviations: params.abbreviations?.join(","),
      deviceIds: params.deviceIds?.join(",")
    });
    return response.data;
  }

  async getBasicsAbbreviations(systemKey: string) {
    const response = await this._get(
      `/systems/${this.encode(systemKey)}/basics/abbreviations`,
      {},
      { cacheTtlMs: CACHE_TTL_MS.abbreviations }
    );
    return response.data;
  }

  async getBasicsAbbreviationInfo(systemKey: string, abbreviationId: string) {
    const response = await this._get(
      `/systems/${this.encode(systemKey)}/basics/abbreviations/${this.encode(abbreviationId)}`
    );
    return response.data;
  }

  async getBasicsAbbreviationMeasurements(params: {
    systemKey: string;
    abbreviationId: string;
    from: string;
    to: string;
    resolution?: string;
    includeInterval?: number;
  }) {
    const path = `/systems/${this.encode(params.systemKey)}/basics/abbreviations/${this.encode(params.abbreviationId)}/measurements`;
    const response = await this._get(path, {
      from: params.from,
      to: params.to,
      resolution: params.resolution,
      includeInterval: params.includeInterval
    });
    return response.data;
  }

  async getBasicsBulkMeasurements(params: {
    systemKey: string;
    from: string;
    to: string;
    format?: string;
    abbreviations?: string;
    includeInterval?: number;
    delimiter?: string;
    lineBreak?: string;
    decimalPoint?: string;
    emptyPlaceholder?: string;
    precision?: number;
  }) {
    const path = `/systems/${this.encode(params.systemKey)}/basics/bulk/measurements`;
    const response = await this._get(path, {
      from: params.from,
      to: params.to,
      format: params.format,
      abbreviations: params.abbreviations,
      includeInterval: params.includeInterval,
      delimiter: params.delimiter,
      lineBreak: params.lineBreak,
      decimalPoint: params.decimalPoint,
      emptyPlaceholder: params.emptyPlaceholder,
      precision: params.precision
    });
    return response.data;
  }

  async getCalculationsAbbreviations(systemKey: string) {
    const response = await this._get(
      `/systems/${this.encode(systemKey)}/calculations/abbreviations`
    );
    return response.data;
  }

  async getCalculationsAbbreviationInfo(systemKey: string, abbreviationId: string) {
    const response = await this._get(
      `/systems/${this.encode(systemKey)}/calculations/abbreviations/${this.encode(abbreviationId)}`
    );
    return response.data;
  }

  async getCalculationsAbbreviationMeasurements(params: {
    systemKey: string;
    abbreviationId: string;
    from: string;
    to: string;
    resolution?: string;
  }) {
    const path = `/systems/${this.encode(params.systemKey)}/calculations/abbreviations/${this.encode(params.abbreviationId)}/measurements`;
    const response = await this._get(path, {
      from: params.from,
      to: params.to,
      resolution: params.resolution
    });
    return response.data;
  }

  async getCalculationsBulkMeasurements(params: {
    systemKey: string;
    from: string;
    to: string;
    format?: string;
    abbreviations?: string;
    delimiter?: string;
    lineBreak?: string;
    decimalPoint?: string;
    emptyPlaceholder?: string;
    precision?: number;
  }) {
    const path = `/systems/${this.encode(params.systemKey)}/calculations/bulk/measurements`;
    const response = await this._get(path, {
      from: params.from,
      to: params.to,
      format: params.format,
      abbreviations: params.abbreviations,
      delimiter: params.delimiter,
      lineBreak: params.lineBreak,
      decimalPoint: params.decimalPoint,
      emptyPlaceholder: params.emptyPlaceholder,
      precision: params.precision
    });
    return response.data;
  }

  async getCalculationsSimulation(params: {
    systemKey: string;
    from: string;
    to: string;
    resolution?: string;
    considerPowerControl?: boolean;
  }) {
    const path = `/systems/${this.encode(params.systemKey)}/calculations/simulation`;
    const response = await this._get(path, {
      from: params.from,
      to: params.to,
      resolution: params.resolution,
      considerPowerControl: params.considerPowerControl
    });
    return response.data;
  }

  async getSatelliteIrradiance(params: {
    systemKey: string;
    from: string;
    to: string;
    resolution?: string;
  }) {
    const path = `/systems/${this.encode(params.systemKey)}/satellite/irradiance`;
    const response = await this._get(path, {
      from: params.from,
      to: params.to,
      resolution: params.resolution
    });
    return response.data;
  }

  async getForecastYieldSpecificEnergy(params: { systemKey: string; from: string; to: string }) {
    const path = `/systems/${this.encode(params.systemKey)}/forecasts/yield/specific-energy`;
    const response = await this._get(path, {
      from: params.from,
      to: params.to
    });
    return response.data;
  }

  async getForecast(params: {
    systemKey: string;
    from?: string;
    to?: string;
    format?: string;
    resolution?: string;
    timezone?: string;
    category?: string;
  }) {
    const path = `/systems/${this.encode(params.systemKey)}/forecasts/forecast`;
    const response = await this._get(path, {
      from: params.from,
      to: params.to,
      format: params.format ?? "json",
      resolution: params.resolution,
      timezone: params.timezone,
      category: params.category
    });
    return response.data;
  }
}
