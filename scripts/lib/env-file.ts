// Reads and writes the gitignored env files (apps/web/.env.local, services/engine/.env)
// without ever printing a value. Writing keeps every other line, comments included.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

export const ENV_FILES = {
  web: join(ROOT, "apps", "web", ".env.local"),
  engine: join(ROOT, "services", "engine", ".env"),
} as const;

export type EnvTarget = keyof typeof ENV_FILES;

const LINE = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/;

function unquote(raw: string): string {
  const value = raw.trim();
  if (value.startsWith('"') && value.endsWith('"') && value.length >= 2) {
    try {
      return JSON.parse(value) as string;
    } catch {
      return value.slice(1, -1);
    }
  }
  if (value.startsWith("'") && value.endsWith("'") && value.length >= 2) {
    return value.slice(1, -1);
  }
  return value;
}

export function readEnvFile(path: string): Map<string, string> {
  const values = new Map<string, string>();
  if (!existsSync(path)) return values;
  for (const line of readFileSync(path, "utf8").split("\n")) {
    if (line.trim().startsWith("#")) continue;
    const match = LINE.exec(line);
    if (match) values.set(match[1], unquote(match[2]));
  }
  return values;
}

function encode(value: string): string {
  return /^[A-Za-z0-9_\-.:/+=@]*$/.test(value) ? value : JSON.stringify(value);
}

// Sets one variable: replaces its line if present, otherwise appends it.
export function writeEnvValue(
  path: string,
  name: string,
  value: string,
): "updated" | "added" {
  const lines = existsSync(path)
    ? readFileSync(path, "utf8").replace(/\n+$/, "").split("\n")
    : ["# Local secrets and settings. Never commit this file."];
  let found = false;
  const next = lines.map((line) => {
    const match = LINE.exec(line);
    if (!line.trim().startsWith("#") && match && match[1] === name) {
      found = true;
      return `${name}=${encode(value)}`;
    }
    return line;
  });
  if (!found) next.push(`${name}=${encode(value)}`);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, next.join("\n") + "\n", { mode: 0o600 });
  return found ? "updated" : "added";
}

// process.env first (so a shell export wins), then the env file.
export function envValue(name: string, target: EnvTarget = "web"): string {
  const fromProcess = process.env[name];
  if (fromProcess) return fromProcess;
  return readEnvFile(ENV_FILES[target]).get(name) ?? "";
}
