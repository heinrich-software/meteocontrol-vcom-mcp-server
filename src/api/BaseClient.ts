import { AxiosResponse } from "axios";
import { GetOptions, HttpSession } from "./HttpSession";

export abstract class BaseClient {
  constructor(protected readonly session: HttpSession) {}

  protected async _get<T = unknown>(
    path: string,
    params: Record<string, unknown> = {},
    options: GetOptions = {}
  ): Promise<AxiosResponse<T>> {
    return this.session.get<T>(path, params, options);
  }

  protected async _post<T = unknown>(
    path: string,
    data: Record<string, unknown> = {}
  ): Promise<AxiosResponse<T>> {
    return this.session.post<T>(path, data);
  }

  protected async _patch<T = unknown>(
    path: string,
    data: Record<string, unknown> = {}
  ): Promise<AxiosResponse<T>> {
    return this.session.patch<T>(path, data);
  }

  protected encode(val: string): string {
    return encodeURIComponent(val);
  }
}
