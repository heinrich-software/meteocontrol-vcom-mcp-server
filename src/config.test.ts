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
});
