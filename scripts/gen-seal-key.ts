// Generates the local secrets for Burhan (task T0.09) and writes them to the gitignored env files:
//   apps/web/.env.local and services/engine/.env
// Existing values are kept, so running this twice is safe. Secret values are never printed.
// The public half of the Seal key is saved to data/demo/scenario/seal-public-jwk.json (safe to commit).
// Run with: pnpm secrets:gen
import { createPublicKey, generateKeyPairSync, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const webEnvPath = join(root, "apps", "web", ".env.local");
const engineEnvPath = join(root, "services", "engine", ".env");
const jwkPath = join(root, "data", "demo", "scenario", "seal-public-jwk.json");
const kid = "fujairah-finance-2026-11";

function parseEnv(path: string): Map<string, string> {
  const values = new Map<string, string>();
  if (!existsSync(path)) return values;
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const match = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (match) values.set(match[1], match[2]);
  }
  return values;
}

function writeEnv(path: string, values: Map<string, string>) {
  mkdirSync(dirname(path), { recursive: true });
  const body = [...values].map(([key, value]) => `${key}=${value}`).join("\n");
  writeFileSync(
    path,
    `# Local secrets and settings. Never commit this file.\n${body}\n`,
    { mode: 0o600 },
  );
}

const report: string[] = [];
function ensure(
  values: Map<string, string>,
  key: string,
  make: () => string,
  file: string,
) {
  if (values.get(key)) {
    report.push(`kept       ${key} (${file})`);
    return;
  }
  values.set(key, make());
  report.push(`generated  ${key} (${file})`);
}

const secret = () => randomBytes(32).toString("base64url");
const web = parseEnv(webEnvPath);
const engine = parseEnv(engineEnvPath);

// Shared between web and engine: reuse whichever side already has it.
const engineKey =
  web.get("ENGINE_API_KEY") || engine.get("ENGINE_API_KEY") || secret();
ensure(web, "ENGINE_API_KEY", () => engineKey, "web");
ensure(engine, "ENGINE_API_KEY", () => engineKey, "engine");

ensure(web, "SEAL_RECIPIENT_PEPPER", secret, "web");
ensure(web, "DEMO_RESET_TOKEN", secret, "web");
ensure(
  web,
  "SEAL_SIGNING_PRIVATE_KEY_PEM",
  () => {
    const { privateKey } = generateKeyPairSync("ed25519");
    const pem = privateKey
      .export({ type: "pkcs8", format: "pem" })
      .toString()
      .trim();
    // One line with escaped newlines, in double quotes, so dotenv restores the PEM.
    return `"${pem.replace(/\n/g, "\\n")}"`;
  },
  "web",
);
ensure(web, "SEAL_SIGNING_KID", () => kid, "web");

const defaults: Array<[Map<string, string>, string, string, string]> = [
  [web, "NEXT_PUBLIC_APP_URL", "http://localhost:3000", "web"],
  [web, "ENGINE_URL", "http://localhost:8000", "web"],
  [web, "ENGINE_MOCK", "true", "web"],
  [web, "DEMO_MODE", "true", "web"],
  [web, "LLM_CACHE", "true", "web"],
  [web, "LOG_LEVEL", "info", "web"],
  [web, "OPENAI_MODEL_AGENT", "gpt-6-astra", "web"],
  [web, "OPENAI_MODEL_FAST", "gpt-6-luna", "web"],
  [engine, "DEMO_MODE", "true", "engine"],
  [engine, "REPLAY_MODE", "always", "engine"],
  [engine, "REPLAY_SPEED", "1.0", "engine"],
  [engine, "LIVE_LOOKUPS", "false", "engine"],
  [engine, "LLM_CACHE", "true", "engine"],
  [engine, "LOG_LEVEL", "info", "engine"],
  [engine, "OPENAI_MODEL_AGENT", "gpt-6-astra", "engine"],
  [engine, "OPENAI_MODEL_FAST", "gpt-6-luna", "engine"],
];
for (const [values, key, value, file] of defaults)
  ensure(values, key, () => value, file);

writeEnv(webEnvPath, web);
writeEnv(engineEnvPath, engine);

// Public key for the seal_keys table and /api/seal/jwks. Always derived from the private key in use.
const pem = (web.get("SEAL_SIGNING_PRIVATE_KEY_PEM") ?? "")
  .replace(/^"|"$/g, "")
  .replace(/\\n/g, "\n");
const jwk = createPublicKey(pem).export({ format: "jwk" });
mkdirSync(dirname(jwkPath), { recursive: true });
const publicKey = {
  ...jwk,
  kid: web.get("SEAL_SIGNING_KID"),
  use: "sig",
  alg: "EdDSA",
};
writeFileSync(jwkPath, JSON.stringify(publicKey, null, 2) + "\n");

process.stdout.write(report.join("\n") + "\n");
process.stdout.write(
  "Public Seal key written to data/demo/scenario/seal-public-jwk.json\n",
);
process.stdout.write(
  "Secret values were written to the env files and are not shown here.\n",
);
