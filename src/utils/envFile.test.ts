import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadEnvFile, parseEnvContent } from "./envFile";

describe("envFile", () => {
  it("parses plain, quoted, exported and commented entries", () => {
    const content = [
      "\uFEFF# leading comment",
      "PLAIN=value",
      "WITH_INLINE=abc # trailing comment",
      'DOUBLE="secret#with\\nnewline\\"and\\\\slash\\r\\t"',
      "SINGLE='literal#value\\nkept'",
      "export EXPORTED=yes",
      "INVALID-KEY=ignored",
      "NO_EQUALS",
      "EMPTY="
    ].join("\r\n");

    expect(parseEnvContent(content)).toEqual({
      PLAIN: "value",
      WITH_INLINE: "abc",
      DOUBLE: 'secret#with\nnewline"and\\slash\r\t',
      SINGLE: "literal#value\\nkept",
      EXPORTED: "yes",
      EMPTY: ""
    });
  });

  it("loads values from a file without overwriting existing variables", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vcom-env-test-"));
    const envPath = path.join(dir, ".env");
    try {
      fs.writeFileSync(envPath, 'EXISTING="from-file"\nNEW_KEY="loaded#1"\n');
      const target: NodeJS.ProcessEnv = { EXISTING: "from-env" };

      loadEnvFile(envPath, target);

      expect(target).toEqual({ EXISTING: "from-env", NEW_KEY: "loaded#1" });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("ignores missing files silently", () => {
    const target: NodeJS.ProcessEnv = {};
    expect(() => loadEnvFile("/nonexistent/path/.env", target)).not.toThrow();
    expect(target).toEqual({});
  });
});
