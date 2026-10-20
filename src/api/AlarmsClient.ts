import { omitUndefined } from "../utils/omitUndefined";
import { BaseClient } from "./BaseClient";
import { CallOptions } from "./types";

export interface AlarmFilters {
  systemKey?: string[];
  status?: string[];
  severity?: string[];
  alarmType?: string[];
  componentType?: string[];
  ticketIds?: string[];
  createdFrom?: string;
  createdTo?: string;
  lastChangedFrom?: string;
  lastChangedTo?: string;
  startedFrom?: string;
  startedTo?: string;
}

export class AlarmsClient extends BaseClient {
  async getAlarms(params: AlarmFilters, options: CallOptions = {}) {
    const response = await this._get(
      "/alarms",
      omitUndefined({
        systemKey: params.systemKey?.join(","),
        status: params.status?.join(","),
        severity: params.severity?.join(","),
        alarmType: params.alarmType?.join(","),
        componentType: params.componentType?.join(","),
        ticketId: params.ticketIds?.join(","),
        "createdAt[from]": params.createdFrom,
        "createdAt[to]": params.createdTo,
        "lastChangedAt[from]": params.lastChangedFrom,
        "lastChangedAt[to]": params.lastChangedTo,
        "startedAt[from]": params.startedFrom,
        "startedAt[to]": params.startedTo
      }),
      { signal: options.signal }
    );
    return response.data;
  }

  async getAlarm(alarmId: string, options: CallOptions = {}) {
    const response = await this._get(
      `/alarms/${this.encode(alarmId)}`,
      {},
      { signal: options.signal }
    );
    return response.data;
  }
}
