// Applies the SQL files in supabase/migrations to the Supabase project, in order, through the
// Supabase Management API. Each file runs in one transaction and is recorded in
// supabase_migrations.schema_migrations (the table the Supabase CLI and dashboard use), so a
// file is never applied twice.
//
//   pnpm db:migrate             apply the files that are not applied yet
//   pnpm db:migrate --status    only list which files are applied
//
// Needs a Supabase personal access token (not the project's secret key):
//   pnpm secrets:set SUPABASE_ACCESS_TOKEN web
// The project comes from NEXT_PUBLIC_SUPABASE_URL (or SUPABASE_PROJECT_REF). Nothing secret is printed.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { envValue, ROOT } from "./lib/env-file.ts";

const statusOnly = process.argv.includes("--status");

function fail(message: string): never {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

function projectRef(): string {
  const explicit = envValue("SUPABASE_PROJECT_REF");
  if (explicit) return explicit;
  const url = envValue("NEXT_PUBLIC_SUPABASE_URL");
  const match = /^https:\/\/([a-z0-9]+)\.supabase\.co/.exec(url);
  return match ? match[1] : "";
}

const token = envValue("SUPABASE_ACCESS_TOKEN");
const ref = projectRef();
if (!token || !ref) {
  fail(
    [
      "pnpm db:migrate needs two things it does not have yet:",
      ref
        ? `  project: ${ref} (found)`
        : "  project: set NEXT_PUBLIC_SUPABASE_URL in apps/web/.env.local",
      token ? "  access token: found" : "  access token: missing",
      "",
      "To add the access token:",
      "  1. Open https://supabase.com/dashboard/account/tokens and click Generate new token.",
      "  2. Name it burhan-migrate and copy it.",
      "  3. In the repository folder run:  pnpm secrets:set SUPABASE_ACCESS_TOKEN web",
      "  4. Paste the token at the hidden prompt and press Enter, then run pnpm db:migrate again.",
      "",
      "Without a token you can also paste each file of supabase/migrations, in order, into the",
      "SQL editor of the Supabase dashboard and press Run.",
    ].join("\n"),
  );
}

async function query<T = Record<string, unknown>>(sql: string): Promise<T[]> {
  const response = await fetch(
    `https://api.supabase.com/v1/projects/${ref}/database/query`,
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ query: sql }),
    },
  );
  const text = await response.text();
  if (!response.ok) {
    let message = text.slice(0, 500);
    try {
      message = (JSON.parse(text) as { message?: string }).message ?? message;
    } catch {
      // keep the raw text
    }
    throw new Error(`HTTP ${response.status}: ${message}`);
  }
  return text ? (JSON.parse(text) as T[]) : [];
}

const dir = join(ROOT, "supabase", "migrations");
const files = readdirSync(dir)
  .filter((file) => /^\d{14}_[a-z0-9_]+\.sql$/.test(file))
  .sort();

await query(
  "create schema if not exists supabase_migrations; " +
    "create table if not exists supabase_migrations.schema_migrations (version text primary key, statements text[], name text);",
);
const applied = await query<{ version: string; name: string | null }>(
  "select version, name from supabase_migrations.schema_migrations",
);
// A file counts as applied when its version or its name is recorded (the Supabase MCP and the
// dashboard record their own version number with the same name).
const isApplied = (version: string, name: string) =>
  applied.some((row) => row.version === version || row.name === name);

let count = 0;
for (const file of files) {
  const version = file.slice(0, 14);
  const name = file.slice(15, -4);
  if (isApplied(version, name)) {
    process.stdout.write(`applied   ${file}\n`);
    continue;
  }
  if (statusOnly) {
    process.stdout.write(`pending   ${file}\n`);
    continue;
  }
  const sql = readFileSync(join(dir, file), "utf8");
  const record = `insert into supabase_migrations.schema_migrations (version, name, statements) values ('${version}', '${name}', array[]::text[]);`;
  try {
    await query(`begin;\n${sql}\n${record}\ncommit;`);
  } catch (error) {
    fail(
      `Failed on ${file}: ${error instanceof Error ? error.message : "unknown error"}. Nothing from this file was kept.`,
    );
  }
  count += 1;
  process.stdout.write(`applied   ${file} (now)\n`);
}
process.stdout.write(
  statusOnly
    ? "Status only, nothing changed.\n"
    : `Done. ${count} file(s) applied.\n`,
);
