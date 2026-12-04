// Saves one secret into a gitignored env file without showing it on screen.
//
//   pnpm secrets:set NAME [web|engine]
//
// web (the default) writes apps/web/.env.local; engine writes services/engine/.env.
// The value is typed or pasted at a hidden prompt (nothing is echoed). It can also be piped in:
//   printf '%s' "$VALUE" | pnpm secrets:set NAME web
// The value is never printed. Restart pnpm dev afterwards so the server reads it.
import { ENV_FILES, writeEnvValue, type EnvTarget } from "./lib/env-file.ts";

function fail(message: string): never {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

function readPiped(): Promise<string> {
  return new Promise((resolve, reject) => {
    let text = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (chunk: string) => {
      text += chunk;
    });
    process.stdin.on("end", () => resolve(text.replace(/\r?\n$/, "")));
    process.stdin.on("error", reject);
  });
}

function readHidden(prompt: string): Promise<string> {
  return new Promise((resolve) => {
    const stdin = process.stdin;
    process.stdout.write(prompt);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    let value = "";
    const finish = (result: string | null) => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.removeListener("data", onData);
      process.stdout.write("\n");
      if (result === null) {
        process.stderr.write("Cancelled. Nothing was saved.\n");
        process.exit(130);
      }
      resolve(result);
    };
    const onData = (chunk: string) => {
      for (const char of chunk) {
        if (char === "\r" || char === "\n") return finish(value);
        if (char === "\u0003" || char === "\u0004") return finish(null);
        if (char === "\u007f" || char === "\b") value = value.slice(0, -1);
        else if (char >= " ") value += char;
      }
    };
    stdin.on("data", onData);
  });
}

const [name, targetArg = "web"] = process.argv.slice(2);
if (!name || !/^[A-Z][A-Z0-9_]*$/.test(name)) {
  fail(
    "Usage: pnpm secrets:set NAME [web|engine]   (NAME in capitals, for example SUPABASE_SECRET_KEY)",
  );
}
if (targetArg !== "web" && targetArg !== "engine") {
  fail("The second argument must be web or engine.");
}
const target = targetArg as EnvTarget;

const raw = process.stdin.isTTY
  ? await readHidden(
      `Paste the value for ${name} and press Enter (it will not be shown): `,
    )
  : await readPiped();
const value = raw.trim();
if (!value) fail("No value was given. Nothing was saved.");
if (/[\r\n]/.test(value))
  fail("The value must be a single line. Nothing was saved.");

const result = writeEnvValue(ENV_FILES[target], name, value);
const where = target === "web" ? "apps/web/.env.local" : "services/engine/.env";
process.stdout.write(
  `${result === "updated" ? "Updated" : "Saved"} ${name} in ${where}. Restart pnpm dev to use it.\n`,
);
