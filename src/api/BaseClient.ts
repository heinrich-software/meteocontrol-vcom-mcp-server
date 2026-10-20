import { HttpSession } from "./HttpSession";
import { ApiResponse, RequestOptions } from "./types";

export abstract class BaseClient {
  constructor(protected readonly session: HttpSession) {}

  protected async _get<T = unknown>(
    path: string,
    params: Record<string, unknown> = {},
    options: RequestOptions = {}
  ): Promise<ApiResponse<T>> {
    return this.session.get<T>(path, params, options);
  }

  protected async _post<T = unknown>(
    path: string,
    data: Record<string, unknown> = {},
    options: RequestOptions = {}
  ): Promise<ApiResponse<T>> {
    return this.session.post<T>(path, data, options);
  }

  protected async _patch<T = unknown>(
    path: string,
    data: Record<string, unknown> = {},
    options: RequestOptions = {}
  ): Promise<ApiResponse<T>> {
    return this.session.patch<T>(path, data, options);
  }

  protected encode(val: string): string {
    return encodeURIComponent(val);
  }
}
