import fs from "fs";
import path from "path";
import { VERSION } from "./version";

function readJson(file: string) {
  return JSON.parse(fs.readFileSync(path.resolve(__dirname, "..", file), "utf8"));
}

describe("VERSION", () => {
  it("matches package.json", () => {
    expect(VERSION).toBe(readJson("package.json").version);
  });

  it("matches server.json version and package version", () => {
    const server = readJson("server.json");
    expect(VERSION).toBe(server.version);
    expect(VERSION).toBe(server.packages[0].version);
  });
});
