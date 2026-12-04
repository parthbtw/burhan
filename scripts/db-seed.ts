// Seeds the Supabase database with the demo data, from the same typed fixtures and seed(now)
// function the in-memory store uses, so both backends start identical.
//
//   pnpm db:seed               delete every is_demo row and load the seed (needs the secret key)
//   pnpm db:seed --sql         write the seed as SQL files to supabase/seed/generated/ instead
//   pnpm db:seed --dry-run     only count the rows
//   pnpm demo:reset            reset whichever backend is active: the database when
//                              NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY are set, otherwise
//                              the running app's memory store through POST /api/demo/reset
//
// Only is_demo rows are ever deleted. Secret values are read from the env files and never printed.
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { seed } from "../apps/web/lib/demo/seed.ts";
import { toDbTables, type DbTables } from "../apps/web/lib/supabase/schema.ts";
import { envValue, ROOT } from "./lib/env-file.ts";

const args = new Set(process.argv.slice(2));
const started = Date.now();

function fail(message: string): never {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

function counts(tables: DbTables): string {
  return Object.entries(tables)
    .filter(([, rows]) => rows.length)
    .map(([table, rows]) => `${table} ${rows.length}`)
    .join(", ");
}

function databaseSettings(): { url: string; key: string } | null {
  if (envValue("DATA_BACKEND").toLowerCase() === "memory") return null;
  const url = envValue("NEXT_PUBLIC_SUPABASE_URL").replace(/\/+$/, "");
  const key = envValue("SUPABASE_SECRET_KEY");
  return url && key ? { url, key } : null;
}

async function resetDatabase(
  settings: { url: string; key: string },
  tables: DbTables,
  seededAt: string,
) {
  const response = await fetch(`${settings.url}/rest/v1/rpc/burhan_reset`, {
    method: "POST",
    headers: { apikey: settings.key, "content-type": "application/json" },
    body: JSON.stringify({ p_tables: tables, p_seeded_at: seededAt }),
  });
  if (!response.ok) {
    let code = String(response.status);
    try {
      const body = (await response.json()) as {
        code?: string;
        message?: string;
      };
      code =
        `${response.status} ${body.code ?? ""} ${body.message ?? ""}`.trim();
    } catch {
      // keep the status only
    }
    fail(`The database refused the seed (${code}). Did pnpm db:migrate run?`);
  }
  return (await response.json()) as { version: number; seeded_at: string };
}

async function resetMemoryStore() {
  const token = envValue("DEMO_RESET_TOKEN");
  if (!token) fail("DEMO_RESET_TOKEN is not set. Run pnpm secrets:gen first.");
  const base = (
    envValue("NEXT_PUBLIC_APP_URL") || "http://localhost:3000"
  ).replace(/\/+$/, "");
  let response: Response;
  try {
    response = await fetch(`${base}/api/demo/reset`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token }),
    });
  } catch {
    fail(
      `The app is not running at ${base}. Start it with pnpm dev:web, then run this again.`,
    );
  }
  if (!response.ok)
    fail(`The app refused the reset (HTTP ${response.status}).`);
  const body = (await response.json()) as {
    data: { seeded_at: string; version: number };
  };
  process.stdout.write(
    `Reset the in-memory demo store at ${base} (version ${body.data.version}) in ${Date.now() - started} ms.\n`,
  );
}

// SQL files that can be run one by one (for example through the Supabase SQL editor).
// The first file resets and loads the small tables; the rest add the remaining rows.
function writeSqlChunks(tables: DbTables, seededAt: string): string[] {
  const dir = join(ROOT, "supabase", "seed", "generated");
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const limit = 40_000;
  const quote = (json: string) => {
    if (json.includes("$burhan$"))
      fail("The seed contains the SQL quote marker; change it.");
    return `$burhan$${json}$burhan$`;
  };
  const chunks: string[] = [];
  const first: DbTables = {};
  let firstSize = 0;
  const later: Array<{ table: string; rows: DbTables[string] }> = [];
  for (const [table, rows] of Object.entries(tables)) {
    const size = JSON.stringify(rows).length;
    if (firstSize + size <= limit) {
      first[table] = rows;
      firstSize += size;
      continue;
    }
    let batch: DbTables[string] = [];
    let batchSize = 0;
    for (const row of rows) {
      const rowSize = JSON.stringify(row).length;
      if (batch.length && batchSize + rowSize > limit) {
        later.push({ table, rows: batch });
        batch = [];
        batchSize = 0;
      }
      batch.push(row);
      batchSize += rowSize;
    }
    if (batch.length) later.push({ table, rows: batch });
  }
  chunks.push(
    `-- Burhan demo seed, part 1: deletes only is_demo rows, then loads the first tables.\n` +
      `select public.burhan_reset(${quote(JSON.stringify(first))}::jsonb, '${seededAt}'::timestamptz);\n`,
  );
  later.forEach((item, index) => {
    const last = index === later.length - 1;
    chunks.push(
      `-- Burhan demo seed, part ${index + 2}: ${item.table} (${item.rows.length} rows).\n` +
        `select public.burhan_apply(${quote(JSON.stringify([{ op: "upsert", table: item.table, rows: item.rows }]))}::jsonb, ${last}, 'seed');\n`,
    );
  });
  const files = chunks.map((sql, index) => {
    const file = join(dir, `${String(index + 1).padStart(2, "0")}-seed.sql`);
    writeFileSync(file, sql);
    return file;
  });
  return files;
}

const now = new Date();
const data = seed(now);
const tables = toDbTables(data);

if (args.has("--dry-run")) {
  process.stdout.write(`Seed rows: ${counts(tables)}\n`);
  process.exit(0);
}

if (args.has("--sql")) {
  const files = writeSqlChunks(tables, data.seeded_at);
  process.stdout.write(
    `Wrote ${files.length} SQL files to supabase/seed/generated (seeded_at ${data.seeded_at}). Run them in order.\n`,
  );
  process.stdout.write(
    `${readdirSync(join(ROOT, "supabase", "seed", "generated")).join("\n")}\n`,
  );
  process.exit(0);
}

const settings = databaseSettings();
if (!settings) {
  if (args.has("--reset-demo")) {
    await resetMemoryStore();
    process.exit(0);
  }
  fail(
    "NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY are needed to seed the database.\n" +
      "Save the secret key with: pnpm secrets:set SUPABASE_SECRET_KEY web\n" +
      "(Or run pnpm db:seed --sql to get SQL files instead.)",
  );
}

const result = await resetDatabase(settings, tables, data.seeded_at);
process.stdout.write(
  `Seeded the database: ${counts(tables)}.\n` +
    `Version ${result.version}, seeded at ${new Date(result.seeded_at).toISOString()}, in ${Date.now() - started} ms.\n`,
);
