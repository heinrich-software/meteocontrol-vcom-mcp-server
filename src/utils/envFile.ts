import fs from "node:fs";

const KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

function parseDoubleQuoted(raw: string): string {
  let result = "";
  for (let i = 1; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === "\\" && i + 1 < raw.length) {
      const next = raw[++i];
      if (next === "n") result += "\n";
      else if (next === "r") result += "\r";
      else if (next === "t") result += "\t";
      else result += next;
      continue;
    }
    if (ch === '"') return result;
    result += ch;
  }
  return result;
}

function parseSingleQuoted(raw: string): string {
  const end = raw.indexOf("'", 1);
  return end === -1 ? raw.slice(1) : raw.slice(1, end);
}

export function parseEnvContent(content: string): Record<string, string> {
  const parsed: Record<string, string> = {};
  const normalized = content.charCodeAt(0) === 0xfeff ? content.slice(1) : content;

  for (const rawLine of normalized.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    const withoutExport = trimmed.startsWith("export ") ? trimmed.slice(7).trimStart() : trimmed;
    const eqIndex = withoutExport.indexOf("=");
    if (eqIndex <= 0) continue;

    const key = withoutExport.slice(0, eqIndex).trim();
    if (!KEY_PATTERN.test(key)) continue;

    const rawValue = withoutExport.slice(eqIndex + 1).trimStart();
    if (rawValue.startsWith('"')) {
      parsed[key] = parseDoubleQuoted(rawValue);
    } else if (rawValue.startsWith("'")) {
      parsed[key] = parseSingleQuoted(rawValue);
    } else {
      const commentIndex = rawValue.search(/\s+#/);
      parsed[key] = (commentIndex === -1 ? rawValue : rawValue.slice(0, commentIndex)).trimEnd();
    }
  }

  return parsed;
}

export function loadEnvFile(filePath: string, target: NodeJS.ProcessEnv = process.env): void {
  let content: string;
  try {
    content = fs.readFileSync(filePath, "utf8");
  } catch {
    return;
  }

  for (const [key, value] of Object.entries(parseEnvContent(content))) {
    target[key] ??= value;
  }
}
