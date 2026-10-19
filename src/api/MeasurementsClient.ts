import { BaseClient } from "./BaseClient";
import { CACHE_TTL_MS } from "./cacheTtl";
import { MeasurementPoint, MeasurementResponse } from "./types";

function toNumericValue(raw: unknown): number | null {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  if (typeof raw !== "string" || raw.trim() === "") return null;
  const parsed = Number.parseFloat(raw);
  return Number.isFinite(parsed) ? parsed : null;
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
  }): Promise<{ measurements: MeasurementPoint[] }> {
    // Parallelize requests using the optimized wait queue in HttpSession
    const requests = params.measurementType.map(async (type) => {
      const response = await this._get<MeasurementResponse>(
        `/systems/abbreviations/${this.encode(type)}/measurements`,
        { from: params.startDate, to: params.endDate }
      );

      const responseData = response.data;
      if (!responseData || !Array.isArray(responseData.data)) return [];

      const results: MeasurementPoint[] = [];
      for (const entry of responseData.data) {
        if (entry.systemKey !== params.systemKey) continue;
        const measurements = entry[type];
        if (!measurements || !Array.isArray(measurements)) continue;

        for (const m of measurements as Array<{ timestamp: string; value: unknown }>) {
          results.push({
            timestamp: m.timestamp,
            type,
            value: toNumericValue(m.value),
            systemKey: entry.systemKey
          });
        }
      }
      return results;
    });

    const resultsArray = await Promise.all(requests);
    return { measurements: resultsArray.flat() };
  }

  async getBulkMeasurements(params: { systemKey: string; from: string; to: string }) {
    const path = `/systems/${this.encode(params.systemKey)}/bulk/measurements`;
    const response = await this._get(path, {
      from: params.from,
      to: params.to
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

  async getForecastForecast(params: {
    systemKey: string;
    hours_into_future?: number;
    format?: string;
    resolution?: string;
    timezone?: string;
    category?: string;
  }) {
    const path = `/systems/${this.encode(params.systemKey)}/forecasts/forecast`;
    const response = await this._get(path, {
      hours_into_future: params.hours_into_future,
      format: params.format,
      resolution: params.resolution,
      timezone: params.timezone,
      category: params.category
    });
    return response.data;
  }
}
