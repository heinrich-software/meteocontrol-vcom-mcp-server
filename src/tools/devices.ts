import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { jsonResult } from "../toolResult";
import {
  BULK_MAX_SPAN,
  MAX_SPAN,
  STATUS_MAX_SPAN,
  abbreviationSchema,
  abbreviationsPerCallSchema,
  dateSchema,
  deviceBulkResolutionSchema,
  deviceIdsSchema,
  deviceResolutionSchema,
  deviceTypeSchema,
  idSchema,
  spanError,
  systemKeySchema
} from "../validation";
import { READ_ONLY_ANNOTATIONS, errorResult, spanErrorResult } from "./shared";
import type { ServerOptions } from "../server";
import type { ToolContext, ToolErrorResult } from "./shared";

const STATUS_RESOLUTION_ERROR = "Status devices do not support a resolution. Omit resolution.";
const BULK_SPAN_ERROR = `Invalid range: the maximum span for bulk requests is ${BULK_MAX_SPAN.label}. Split the range.`;

const deviceTypeField = deviceTypeSchema.describe(
  "Device type: inverters (DC/AC conversion), sensors (irradiance, temperature, wind), meters (energy/grid meters), statuses (status and alarm signals), stringboxes (DC string monitoring), trackers (solar tracker drives), batteries (storage systems) or power-plant-controllers (grid feed-in control)."
);

const deviceIdField = idSchema(100).describe("Device ID from get_devices.");

type RangeCheck = (
  fromName: string,
  toName: string,
  from?: string,
  to?: string
) => ToolErrorResult | null;

function deviceRangeError(
  rangeError: RangeCheck,
  input: { deviceType: string; from: string; to: string; resolution?: string; bulk: boolean }
): ToolErrorResult | null {
  const { deviceType, from, to, resolution, bulk } = input;
  const isStatus = deviceType === "statuses";
  if (isStatus && resolution) return errorResult(STATUS_RESOLUTION_ERROR);
  const invalidRange = rangeError("from", "to", from, to);
  if (invalidRange) return invalidRange;
  if (isStatus) {
    return spanError(from, to, STATUS_MAX_SPAN, "interval")
      ? errorResult(
          `Invalid range: the maximum span for status devices is ${STATUS_MAX_SPAN.label}. Split the range.`
        )
      : null;
  }
  if (bulk) {
    return spanError(from, to, BULK_MAX_SPAN, "interval") ? errorResult(BULK_SPAN_ERROR) : null;
  }
  const effective = resolution ?? "interval";
  return spanErrorResult(from, to, MAX_SPAN[effective], effective);
}

export function registerDeviceTools(
  server: McpServer,
  ctx: ToolContext,
  _options: ServerOptions
): void {
  const { client, ensureCredentials, withAuditLog, handleApiError, rangeError } = ctx;

  server.registerTool(
    "get_devices",
    {
      title: "List devices",
      description:
        "List the devices of one type in a system, or return the details of one device when deviceId is set. Get systemKey from get_systems; the returned device IDs are the inputs of the other device tools.",
      inputSchema: z.object({
        systemKey: systemKeySchema,
        deviceType: deviceTypeField,
        deviceId: deviceIdField
          .optional()
          .describe("Optional device ID from this tool's list. Omit it to list all devices.")
      }),
      annotations: READ_ONLY_ANNOTATIONS
    },
    async ({ systemKey, deviceType, deviceId }, reqCtx) => {
      const configError = ensureCredentials();
      if (configError) return configError;

      return withAuditLog("get_devices", { systemKey, deviceType, deviceId }, async () => {
        try {
          const options = { signal: reqCtx.mcpReq.signal };
          const data = deviceId
            ? await client.getDevice(systemKey, deviceType, deviceId, options)
            : await client.getDevices(systemKey, deviceType, options);
          return jsonResult(data);
        } catch (error) {
          return handleApiError(error, "get_devices", "get_devices");
        }
      });
    }
  );

  server.registerTool(
    "get_device_abbreviations",
    {
      title: "List device abbreviations",
      description:
        "List the measurement abbreviation IDs a device provides. Get systemKey from get_systems and the device ID from get_devices; use the abbreviations in get_device_measurements.",
      inputSchema: z.object({
        systemKey: systemKeySchema,
        deviceType: deviceTypeField,
        deviceId: deviceIdField
      }),
      annotations: READ_ONLY_ANNOTATIONS
    },
    async ({ systemKey, deviceType, deviceId }, reqCtx) => {
      const configError = ensureCredentials();
      if (configError) return configError;

      return withAuditLog(
        "get_device_abbreviations",
        { systemKey, deviceType, deviceId },
        async () => {
          try {
            const data = await client.getDeviceAbbreviations(systemKey, deviceType, deviceId, {
              signal: reqCtx.mcpReq.signal
            });
            return jsonResult(data);
          } catch (error) {
            return handleApiError(error, "get_device_abbreviations", "get_device_abbreviations");
          }
        }
      );
    }
  );

  server.registerTool(
    "get_device_measurements",
    {
      title: "Get device measurements",
      description:
        "Get measurements of selected devices and abbreviations for a time range. Get systemKey from get_systems, device IDs from get_devices and abbreviations from get_device_abbreviations. Max 10 devices and 5 abbreviations. Max span depends on resolution: 1 day (minute), 31 days (interval to hour), 60 days (day), 1 year (month), unlimited (year); statuses allow 24 hours and no resolution.",
      inputSchema: z.object({
        systemKey: systemKeySchema,
        deviceType: deviceTypeField,
        deviceIds: deviceIdsSchema.describe("1–10 device IDs from get_devices."),
        abbreviations: abbreviationsPerCallSchema.describe(
          "1–5 abbreviation IDs from get_device_abbreviations."
        ),
        from: dateSchema.describe("Start date/time in YYYY-MM-DD or ISO 8601 format."),
        to: dateSchema.describe("End date/time in YYYY-MM-DD or ISO 8601 format."),
        resolution: deviceResolutionSchema
          .optional()
          .describe(
            "Data resolution, defaults to interval. 'minute' only works on blue'Log XM/XC with firmware 2.0 or higher. Not allowed for statuses."
          )
      }),
      annotations: READ_ONLY_ANNOTATIONS
    },
    async ({ systemKey, deviceType, deviceIds, abbreviations, from, to, resolution }, reqCtx) => {
      const configError = ensureCredentials();
      if (configError) return configError;
      const invalid = deviceRangeError(rangeError, {
        deviceType,
        from,
        to,
        resolution,
        bulk: false
      });
      if (invalid) return invalid;

      const params = {
        systemKey,
        type: deviceType,
        deviceIds,
        abbreviations,
        from,
        to,
        resolution
      };
      return withAuditLog("get_device_measurements", params, async () => {
        try {
          const data = await client.getDeviceMeasurements(params, {
            signal: reqCtx.mcpReq.signal
          });
          return jsonResult(data);
        } catch (error) {
          return handleApiError(error, "get_device_measurements", "get_device_measurements");
        }
      });
    }
  );

  server.registerTool(
    "get_device_bulk_measurements",
    {
      title: "Get device bulk measurements",
      description:
        "Get measurements of many devices of one type in one call, grouped by timestamp. Get systemKey from get_systems, device IDs from get_devices and abbreviations from get_device_abbreviations. The time range is at most 24 hours; at most 50 device IDs and 20 abbreviations.",
      inputSchema: z.object({
        systemKey: systemKeySchema,
        deviceType: deviceTypeField,
        from: dateSchema.describe("Start date/time in YYYY-MM-DD or ISO 8601 format."),
        to: dateSchema.describe(
          "End date/time in YYYY-MM-DD or ISO 8601 format. At most 24 hours after from."
        ),
        resolution: deviceBulkResolutionSchema
          .optional()
          .describe(
            "Data resolution, defaults to interval. 'minute' only works on blue'Log XM/XC with firmware 2.0 or higher. Not allowed for statuses."
          ),
        deviceIds: z
          .array(idSchema(100))
          .min(1)
          .max(50)
          .optional()
          .describe("Only return these 1–50 device IDs from get_devices. Omit for all devices."),
        abbreviations: z
          .array(abbreviationSchema)
          .min(1)
          .max(20)
          .optional()
          .describe(
            "Only return these 1–20 abbreviation IDs from get_device_abbreviations. Omit for all."
          )
      }),
      annotations: READ_ONLY_ANNOTATIONS
    },
    async ({ systemKey, deviceType, from, to, resolution, deviceIds, abbreviations }, reqCtx) => {
      const configError = ensureCredentials();
      if (configError) return configError;
      const invalid = deviceRangeError(rangeError, {
        deviceType,
        from,
        to,
        resolution,
        bulk: true
      });
      if (invalid) return invalid;

      const params = {
        systemKey,
        type: deviceType,
        from,
        to,
        resolution,
        deviceIds,
        abbreviations
      };
      return withAuditLog("get_device_bulk_measurements", params, async () => {
        try {
          const data = await client.getDeviceBulkMeasurements(params, {
            signal: reqCtx.mcpReq.signal
          });
          return jsonResult(data);
        } catch (error) {
          return handleApiError(
            error,
            "get_device_bulk_measurements",
            "get_device_bulk_measurements"
          );
        }
      });
    }
  );
}
