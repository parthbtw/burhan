// Copies the web app's settings from apps/web/.env.local into the Vercel project, never printing a value.
//
//   pnpm vercel:env [project-name] [engine-url]
//
// Needs the Vercel CLI to be logged in once (npx vercel@65.14.0 login). Values travel to the CLI on
// stdin, not on the command line, so they never show up in a process list or in this output.
// With an engine URL (the private Hugging Face Space from pnpm engine:space), the deployed app calls
// that engine: ENGINE_API_KEY comes from apps/web/.env.local and the Space token ENGINE_BEARER_TOKEN
// from HF_TOKEN in services/engine/.env. Without one, ENGINE_MOCK is true and the app uses the built-in
// analyzer and the simulated Live scan.
import { spawnSync } from "node:child_process";
import { ENV_FILES, readEnvFile } from "./lib/env-file.ts";

const [project = "burhan", engineUrl = ""] = process.argv.slice(2);
const CLI = ["--yes", "vercel@65.14.0"];

// Public values are baked into the browser bundle anyway, so they are stored as plain config.
const PUBLIC_KEYS = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
];
const SECRET_KEYS = [
  "SUPABASE_SECRET_KEY",
  "OPENAI_API_KEY",
  "SEAL_SIGNING_PRIVATE_KEY_PEM",
  "SEAL_RECIPIENT_PEPPER",
  "DEMO_RESET_TOKEN",
];
const CONFIG_KEYS = [
  "OPENAI_MODEL_AGENT",
  "OPENAI_MODEL_FAST",
  "LLM_TIMEOUT_SECONDS",
  "SEAL_SIGNING_KID",
  "DEMO_MODE",
  "LLM_CACHE",
  "LOG_LEVEL",
];
const FORCED: Record<string, string> = {
  ENGINE_MOCK: engineUrl ? "false" : "true",
  DEMO_MODE: "true",
  ...(engineUrl ? { ENGINE_URL: engineUrl } : {}),
};

const env = readEnvFile(ENV_FILES.web);
const engineEnv = readEnvFile(ENV_FILES.engine);
const missing: string[] = [];
let failed = 0;

function push(name: string, value: string, sensitive: boolean): void {
  const args = [
    ...CLI,
    "env",
    "add",
    name,
    "--environment",
    "production",
    "--project",
    project,
    "--force",
    "--yes",
    sensitive ? "--sensitive" : "--no-sensitive",
  ];
  const result = spawnSync("npx", args, { input: value, encoding: "utf8" });
  if (result.status === 0) {
    process.stdout.write(`set ${name}${sensitive ? " (secret)" : ""}\n`);
  } else {
    failed += 1;
    // The CLI error never contains the value; only the first line is shown.
    const reason =
      (result.stderr || result.stdout || "").trim().split("\n")[0] ?? "";
    process.stdout.write(`FAILED ${name}: ${reason}\n`);
  }
}

for (const name of [...PUBLIC_KEYS, ...SECRET_KEYS, ...CONFIG_KEYS]) {
  if (name in FORCED) continue;
  const value = env.get(name);
  if (!value) {
    missing.push(name);
    continue;
  }
  push(name, value, SECRET_KEYS.includes(name));
}
for (const [name, value] of Object.entries(FORCED)) push(name, value, false);
if (engineUrl) {
  const engineSecrets: Array<[string, string | undefined]> = [
    ["ENGINE_API_KEY", env.get("ENGINE_API_KEY")],
    ["ENGINE_BEARER_TOKEN", engineEnv.get("HF_TOKEN")],
  ];
  for (const [name, value] of engineSecrets) {
    if (value) push(name, value, true);
    else missing.push(name);
  }
}

if (missing.length)
  process.stdout.write(
    `not in apps/web/.env.local (skipped): ${missing.join(", ")}\n`,
  );
process.exit(failed ? 1 : 0);
