import { loadConfig } from "./config";

describe("loadConfig", () => {
  it("applies defaults and reports all missing credentials for an empty env", () => {
    const config = loadConfig({});
    expect(config.missing).toEqual([
      "METEOCONTROL_API_KEY",
      "METEOCONTROL_USERNAME",
      "METEOCONTROL_PASSWORD"
    ]);
    expect(config.logLevel).toBe("info");
    expect(config.enableAudit).toBe(true);
    expect(config.enableWriteTools).toBe(false);
  });

  it("treats empty strings as missing", () => {
    const config = loadConfig({
      METEOCONTROL_API_KEY: "",
      METEOCONTROL_USERNAME: "user",
      METEOCONTROL_PASSWORD: ""
    });
    expect(config.missing).toEqual(["METEOCONTROL_API_KEY", "METEOCONTROL_PASSWORD"]);
    expect(config.apiKey).toBeUndefined();
    expect(config.username).toBe("user");
  });

  it("returns credentials when all are set", () => {
    const config = loadConfig({
      METEOCONTROL_API_KEY: "k",
      METEOCONTROL_USERNAME: "u",
      METEOCONTROL_PASSWORD: "p"
    });
    expect(config.missing).toEqual([]);
    expect(config.apiKey).toBe("k");
    expect(config.password).toBe("p");
  });

  it("falls back to info for an invalid LOG_LEVEL", () => {
    expect(loadConfig({ LOG_LEVEL: "verbose" }).logLevel).toBe("info");
  });

  it("accepts valid LOG_LEVEL values", () => {
    expect(loadConfig({ LOG_LEVEL: "debug" }).logLevel).toBe("debug");
  });

  it("enables write tools only for the literal string true", () => {
    expect(loadConfig({ METEOCONTROL_ENABLE_WRITE_TOOLS: "true" }).enableWriteTools).toBe(true);
    expect(loadConfig({ METEOCONTROL_ENABLE_WRITE_TOOLS: "1" }).enableWriteTools).toBe(false);
  });

  it("disables audit logging only for the literal string false", () => {
    expect(loadConfig({ ENABLE_AUDIT_LOG: "false" }).enableAudit).toBe(false);
    expect(loadConfig({ ENABLE_AUDIT_LOG: "false" }).warnings).toEqual([]);
    expect(loadConfig({ ENABLE_AUDIT_LOG: "true" }).enableAudit).toBe(true);
    expect(loadConfig({ ENABLE_AUDIT_LOG: "true" }).warnings).toEqual([]);
  });

  it("warns about a malformed ENABLE_AUDIT_LOG and keeps audit logging enabled", () => {
    for (const value of ["0", "FALSE", "no"]) {
      const { enableAudit, warnings } = loadConfig({ ENABLE_AUDIT_LOG: value });
      expect(enableAudit).toBe(true);
      expect(warnings).toEqual([
        'ENABLE_AUDIT_LOG must be exactly "true" or "false". Audit logging stays enabled.'
      ]);
    }
  });

  it("returns no warnings for a clean env", () => {
    expect(
      loadConfig({ LOG_LEVEL: "debug", METEOCONTROL_ENABLE_WRITE_TOOLS: "true" }).warnings
    ).toEqual([]);
    expect(loadConfig({}).warnings).toEqual([]);
  });

  it("warns about an invalid LOG_LEVEL without echoing credentials", () => {
    const { warnings } = loadConfig({ LOG_LEVEL: "verbose", METEOCONTROL_PASSWORD: "secret-pw" });
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("LOG_LEVEL");
    expect(warnings[0]).toContain("info");
    expect(warnings.join()).not.toContain("secret-pw");
  });

  it("warns about a malformed METEOCONTROL_ENABLE_WRITE_TOOLS", () => {
    for (const value of ["1", "TRUE", "yes"]) {
      const { warnings, enableWriteTools } = loadConfig({
        METEOCONTROL_ENABLE_WRITE_TOOLS: value
      });
      expect(enableWriteTools).toBe(false);
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toContain("METEOCONTROL_ENABLE_WRITE_TOOLS");
      expect(warnings[0]).toContain("disabled");
    }
    expect(loadConfig({ METEOCONTROL_ENABLE_WRITE_TOOLS: "false" }).warnings).toEqual([]);
  });

  it("defaults request interval, cache and OAuth client", () => {
    const config = loadConfig({});
    expect(config.minIntervalMs).toBe(2000);
    expect(config.cacheEnabled).toBe(true);
    expect(config.clientId).toBeUndefined();
    expect(config.clientSecret).toBeUndefined();
    expect(config.warnings).toEqual([]);
  });

  it("accepts integer METEOCONTROL_MIN_INTERVAL_MS from 0 to 60000", () => {
    for (const [value, expected] of [
      ["0", 0],
      ["250", 250],
      ["700", 700],
      ["60000", 60000]
    ] as const) {
      const config = loadConfig({ METEOCONTROL_MIN_INTERVAL_MS: value });
      expect(config.minIntervalMs).toBe(expected);
      expect(config.warnings).toEqual([]);
    }
  });

  it("falls back to 2000 and warns for an invalid METEOCONTROL_MIN_INTERVAL_MS", () => {
    for (const value of ["-1", "60001", "1.5", "abc", "1e3", " 500", "0x10"]) {
      const { minIntervalMs, warnings } = loadConfig({ METEOCONTROL_MIN_INTERVAL_MS: value });
      expect(minIntervalMs).toBe(2000);
      expect(warnings).toEqual([
        "METEOCONTROL_MIN_INTERVAL_MS must be an integer between 0 and 60000. Using 2000."
      ]);
    }
  });

  it("treats an empty METEOCONTROL_MIN_INTERVAL_MS as unset", () => {
    const config = loadConfig({ METEOCONTROL_MIN_INTERVAL_MS: "" });
    expect(config.minIntervalMs).toBe(2000);
    expect(config.warnings).toEqual([]);
  });

  it("disables the cache only for the literal string false", () => {
    const off = loadConfig({ METEOCONTROL_CACHE: "false" });
    expect(off.cacheEnabled).toBe(false);
    expect(off.warnings).toEqual([]);
    const on = loadConfig({ METEOCONTROL_CACHE: "true" });
    expect(on.cacheEnabled).toBe(true);
    expect(on.warnings).toEqual([]);
  });

  it("keeps the cache enabled and warns for a malformed METEOCONTROL_CACHE", () => {
    for (const value of ["0", "FALSE", "no"]) {
      const { cacheEnabled, warnings } = loadConfig({ METEOCONTROL_CACHE: value });
      expect(cacheEnabled).toBe(true);
      expect(warnings).toEqual([
        'METEOCONTROL_CACHE must be exactly "true" or "false". Cache stays enabled.'
      ]);
    }
  });

  it("reads optional OAuth client overrides without echoing them in warnings", () => {
    const config = loadConfig({
      METEOCONTROL_CLIENT_ID: "my-client",
      METEOCONTROL_CLIENT_SECRET: "my-client-secret",
      METEOCONTROL_CACHE: "maybe"
    });
    expect(config.clientId).toBe("my-client");
    expect(config.clientSecret).toBe("my-client-secret");
    expect(config.warnings.join()).not.toContain("my-client");
  });

  it("treats empty OAuth client overrides as unset", () => {
    const config = loadConfig({ METEOCONTROL_CLIENT_ID: "", METEOCONTROL_CLIENT_SECRET: "" });
    expect(config.clientId).toBeUndefined();
    expect(config.clientSecret).toBeUndefined();
  });
});
