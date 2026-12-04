// Pre-demo smoke test (task T6.05). Run with: pnpm smoke
// It asks the running web app and engine over HTTP; it never reads an env file or prints a secret.
//   SMOKE_WEB_URL     default http://localhost:3000
//   SMOKE_ENGINE_URL  default http://localhost:8000
//   SMOKE_EXPECT_BACKEND  "supabase" (default) or "memory" for the offline Plan B rehearsal
// Exit code 0 when nothing FAILs (WARN rows are allowed), 1 otherwise.
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

type Status = "PASS" | "WARN" | "FAIL";
interface Row {
  check: string;
  status: Status;
  detail: string;
}

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const webUrl = (process.env.SMOKE_WEB_URL ?? "http://localhost:3000").replace(/\/$/, "");
const engineUrl = (process.env.SMOKE_ENGINE_URL ?? "http://localhost:8000").replace(/\/$/, "");
const expectBackend = process.env.SMOKE_EXPECT_BACKEND === "memory" ? "in_memory_demo" : "supabase";
const HERO_REF = "BRH-2026-0107";
const HERO_REPORTS = 40;
const REPLAY_FILE = join(root, "data", "demo", "replays", "fee-refund-investigation.json");

interface WebHealth {
  web?: string;
  engine?: "ok" | "mock" | "unavailable";
  demo_mode?: boolean;
  store?: { kind?: string; cases?: number; signals?: number; hero_case_reports?: number | null };
  llm?: "configured" | "template";
  engine_info?: { version: string; models: { url: string | null; message: string | null } } | null;
  replay?: { fixtures: number; hero_ready: boolean };
  llm_cache_entries?: number;
}
interface EngineHealth {
  status?: string;
  version?: string;
  models?: { url: string | null; message: string | null };
  replay_mode?: string;
  live_lookups?: boolean;
}
interface CaseDetail {
  ref?: string;
  status?: string;
}

async function getJson<T>(url: string): Promise<{ ok: true; body: T } | { ok: false; reason: string }> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(8000), cache: "no-store" });
    if (!response.ok) return { ok: false, reason: `HTTP ${response.status}` };
    return { ok: true, body: (await response.json()) as T };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : "no answer" };
  }
}

function unwrap<T>(body: unknown): T {
  return (body && typeof body === "object" && "data" in body ? (body as { data: T }).data : body) as T;
}

async function main(): Promise<number> {
  const rows: Row[] = [];
  const add = (check: string, status: Status, detail: string) => rows.push({ check, status, detail });

  // 1. Web app
  const webAnswer = await getJson<unknown>(`${webUrl}/api/health`);
  const web = webAnswer.ok ? unwrap<WebHealth>(webAnswer.body) : null;
  if (!webAnswer.ok) add("Web app", "FAIL", `${webUrl}/api/health: ${webAnswer.reason}. Start it with pnpm dev:web.`);
  else add("Web app", web?.web === "ok" ? "PASS" : "FAIL", `${webUrl} answered`);

  // 2. Engine, asked directly, with its model versions
  const engineAnswer = await getJson<EngineHealth>(`${engineUrl}/health`);
  if (!engineAnswer.ok) {
    add("Engine", "FAIL", `${engineUrl}/health: ${engineAnswer.reason}. Start it with pnpm dev:engine.`);
    add("Engine models", "FAIL", "Engine not reachable, so no model versions.");
  } else {
    const engine = engineAnswer.body;
    add("Engine", engine.status === "ok" ? "PASS" : "FAIL", `version ${engine.version ?? "?"}, replay ${engine.replay_mode ?? "?"}, live lookups ${engine.live_lookups ? "on" : "off"}`);
    const url = engine.models?.url ?? null;
    const message = engine.models?.message ?? null;
    add(
      "Engine models",
      url && message ? "PASS" : "FAIL",
      `link model ${url ?? "not loaded"}, message model ${message ?? "not loaded"}`,
    );
    if (engine.live_lookups) add("Live lookups", "WARN", "LIVE_LOOKUPS is on. The pitch runs with it off.");
  }

  if (web) {
    // 3. The web app's own view of the engine
    if (web.engine === "ok") add("Web to engine", "PASS", "the web app reaches the engine");
    else if (web.engine === "mock") add("Web to engine", "WARN", "ENGINE_MOCK is on: the web app uses mock engine answers");
    else add("Web to engine", "FAIL", "the web app cannot reach the engine (it falls back to the stand-in analyzer)");

    // 4. Demo mode
    add("Demo mode", web.demo_mode ? "PASS" : "FAIL", web.demo_mode ? "DEMO_MODE is on" : "DEMO_MODE is off: demo routes and reset are closed");

    // 5. Database
    const kind = web.store?.kind ?? "unknown";
    if (kind === expectBackend) add("Database", "PASS", `${kind}, ${web.store?.cases ?? "?"} cases, ${web.store?.signals ?? "?"} signals`);
    else if (kind === "in_memory_demo") add("Database", "WARN", "in-memory store (Plan B). Supabase keys are not set on this server.");
    else add("Database", "FAIL", `backend ${kind}, expected ${expectBackend}`);

    // 6. Seed state
    const reports = web.store?.hero_case_reports ?? null;
    add(
      "Seed state",
      reports === HERO_REPORTS ? "PASS" : "FAIL",
      reports === HERO_REPORTS
        ? `${HERO_REF} has ${HERO_REPORTS} reports`
        : `${HERO_REF} has ${reports ?? "no"} reports, expected ${HERO_REPORTS}. Run pnpm demo:reset.`,
    );
    const caseAnswer = await getJson<unknown>(`${webUrl}/api/command/cases/${HERO_REF}`);
    const detail = caseAnswer.ok ? unwrap<CaseDetail>(caseAnswer.body) : null;
    add(
      "Hero case",
      detail?.status === "verified" ? "PASS" : "FAIL",
      detail ? `${HERO_REF} is ${detail.status}, expected verified` : `could not read ${HERO_REF}: ${caseAnswer.ok ? "empty" : caseAnswer.reason}`,
    );

    // 7. Investigation replay
    const fileThere = existsSync(REPLAY_FILE);
    const heroReady = web.replay?.hero_ready ?? false;
    add(
      "Replay fixture",
      fileThere && heroReady ? "PASS" : "FAIL",
      `file ${fileThere ? "present" : "missing"}, web app ${heroReady ? "has the hero replay" : "has no hero replay"}`,
    );

    // 8. LLM: a key is configured, or the cache and templates are ready
    const cache = web.llm_cache_entries ?? 0;
    if (web.llm === "configured") add("LLM", "PASS", `OpenAI key configured, ${cache} cached answers`);
    else if (cache > 0) add("LLM", "WARN", `no OpenAI key: ${cache} cached answers, templates for the rest`);
    else add("LLM", "WARN", "no OpenAI key and no cache: every answer is a template");
  }

  const width = Math.max(...rows.map((row) => row.check.length));
  console.log(`Burhan smoke test: web ${webUrl}, engine ${engineUrl}\n`);
  for (const row of rows) console.log(`${row.status}  ${row.check.padEnd(width)}  ${row.detail}`);
  const failed = rows.filter((row) => row.status === "FAIL").length;
  const warned = rows.filter((row) => row.status === "WARN").length;
  console.log(`\n${failed === 0 ? "READY" : "NOT READY"}: ${rows.length - failed - warned} pass, ${warned} warn, ${failed} fail`);
  return failed === 0 ? 0 : 1;
}

process.exit(await main());
