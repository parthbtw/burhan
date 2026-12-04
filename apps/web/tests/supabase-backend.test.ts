// The database backend, end to end through the real route handlers, against an in-memory
// stand-in for the Supabase functions (burhan_snapshot, burhan_apply, burhan_reset,
// burhan_changes). The stand-in follows the SQL in supabase/migrations: upsert by primary key,
// update of the given columns only, child rows replaced, timestamps returned as +00:00.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

type Row = Record<string, unknown>;

const fake = vi.hoisted(() => {
  const state = {
    tables: {} as Record<string, Row[]>,
    // Never goes back to 0, so a copy cached by an earlier test is never mistaken as current.
    revision: 100,
    version: 0,
    seededAt: "2026-11-10T00:00:00+00:00",
    block: 0,
    calls: [] as string[],
    failNext: null as string | null,
  };
  return state;
});

vi.mock("@/lib/supabase/server", async () => {
  const { TABLES } = await import("@/lib/supabase/schema");
  const pk = (table: string): string[] => {
    if (table === "signal_indicators") return ["signal_id", "indicator_id"];
    if (table === "investigation_events")
      return ["investigation_id", "position"];
    return TABLES.find((spec) => spec.table === table)?.pk ?? ["id"];
  };
  const same = (table: string, a: Row, b: Row) =>
    pk(table).every((c) => a[c] === b[c]);
  const rows = (table: string) => (fake.tables[table] ??= []);
  const toPg = (table: string, row: Row): Row => {
    const spec = TABLES.find((item) => item.table === table);
    const out: Row = { ...row };
    for (const [column, kind] of Object.entries(spec?.columns ?? {})) {
      if (kind === "ts" && typeof out[column] === "string") {
        out[column] = new Date(out[column] as string)
          .toISOString()
          .replace("Z", "+00:00");
      }
    }
    return JSON.parse(JSON.stringify(out)) as Row;
  };
  const upsert = (table: string, given: Row[]) => {
    const keys = Object.keys(given[0] ?? {});
    for (const row of given) {
      const picked = Object.fromEntries(
        keys.map((key) => [key, row[key] ?? null]),
      );
      const existing = rows(table).find((item) => same(table, item, picked));
      if (existing) Object.assign(existing, picked);
      else rows(table).push(picked);
    }
  };
  type Op =
    | { op: "upsert" | "update"; table: string; rows: Row[] }
    | { op: "delete_keys"; table: string; keys: Row[] }
    | { op: "delete_where"; table: string; column: string; values: unknown[] };
  const apply = (ops: Op[]) => {
    for (const op of ops) {
      if (op.op === "upsert") upsert(op.table, op.rows);
      else if (op.op === "update") {
        for (const row of op.rows) {
          const existing = rows(op.table).find((item) =>
            same(op.table, item, row),
          );
          if (existing) Object.assign(existing, row);
        }
      } else if (op.op === "delete_keys") {
        fake.tables[op.table] = rows(op.table).filter(
          (item) => !op.keys.some((key) => same(op.table, item, key)),
        );
      } else if (op.op === "delete_where") {
        const { column, values } = op;
        fake.tables[op.table] = rows(op.table).filter(
          (item) => !values.includes(item[column]),
        );
      }
    }
  };
  async function rpc<T>(
    name: string,
    args: Record<string, unknown>,
  ): Promise<T> {
    fake.calls.push(name);
    if (fake.failNext === name) {
      fake.failNext = null;
      throw new Error(`Database call ${name} failed: test`);
    }
    if (name === "burhan_snapshot") {
      fake.block += 1;
      const base = {
        revision: fake.revision,
        version: fake.version,
        seeded_at: fake.seededAt,
        id_block: fake.block,
      };
      if (args.p_known_revision === fake.revision)
        return { ...base, tables: null } as T;
      const tables = Object.fromEntries(
        Object.entries(fake.tables).map(([table, list]) => [
          table,
          list.map((row) => toPg(table, row)),
        ]),
      );
      return { ...base, tables } as T;
    }
    if (name === "burhan_apply") {
      apply(args.p_ops as Op[]);
      fake.revision += 1;
      if (args.p_bump) fake.version += 1;
      return { revision: fake.revision, version: fake.version } as T;
    }
    if (name === "burhan_reset") {
      const tables = args.p_tables as Record<string, Row[]>;
      for (const table of Object.keys(fake.tables)) {
        fake.tables[table] = fake.tables[table].filter((row) => !row.is_demo);
      }
      for (const [table, list] of Object.entries(tables))
        if (list.length) upsert(table, list);
      fake.seededAt = String(args.p_seeded_at);
      fake.revision += 1;
      fake.version += 1;
      return {
        revision: fake.revision,
        version: fake.version,
        seeded_at: fake.seededAt,
      } as T;
    }
    if (name === "burhan_changes") {
      return {
        version: fake.version,
        seeded_at: fake.seededAt,
        revision: fake.revision,
      } as T;
    }
    throw new Error(`unexpected rpc ${name}`);
  }
  return { rpc, serverClient: () => ({}) };
});

import { GET as changesRoute } from "@/app/api/changes/route";
import { GET as caseRoute } from "@/app/api/command/cases/[id]/route";
import { POST as findingsRoute } from "@/app/api/command/cases/[id]/findings/route";
import { POST as takedownsRoute } from "@/app/api/command/cases/[id]/takedowns/route";
import { POST as sendAllRoute } from "@/app/api/command/cases/[id]/takedowns/send-all/route";
import { POST as investigationRoute } from "@/app/api/command/investigations/route";
import { GET as investigationGetRoute } from "@/app/api/command/investigations/[id]/route";
import { POST as resetRoute } from "@/app/api/demo/reset/route";
import { GET as healthRoute } from "@/app/api/health/route";
import { POST as respondRoute } from "@/app/api/partner/requests/[id]/respond/route";
import { POST as reportRoute } from "@/app/api/verify/report/route";
import type {
  CaseDetail,
  InvestigationDetail,
  ReportResponse,
} from "@/lib/contracts";
import { readChanges, repository } from "@/lib/demo/data";
import { HERO_CASE_ID, HERO_SMS_EN } from "@/lib/demo/fixtures/scenario";
import { getStore, mutate, resetDemo } from "@/lib/demo/store";
import { openSession } from "@/lib/supabase/repository";
import { runInContext } from "@/lib/demo/context";
import { apiRequest, params, readEnvelope } from "./helpers";

const hero = params({ id: HERO_CASE_ID });
const TOKEN = "test-reset-token";
const call = async <T>(response: Response | Promise<Response>) =>
  readEnvelope<T>(await response);
const heroReports = () =>
  (fake.tables.signals ?? []).filter(
    (row) => row.case_id === HERO_CASE_ID && row.source === "citizen_report",
  ).length;
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

beforeEach(async () => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("SUPABASE_SECRET_KEY", "test-secret-key");
  vi.stubEnv("DEMO_RESET_TOKEN", TOKEN);
  fake.tables = {};
  fake.calls = [];
  fake.failNext = null;
  resetDemo(new Date());
  const reset = await call(
    resetRoute(apiRequest("/api/demo/reset", { body: { token: TOKEN } }), {}),
  );
  expect(reset.status).toBe(200);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("database backend selection", () => {
  it("uses the database only when both the URL and the secret key are set", () => {
    expect(repository().kind).toBe("supabase");
    vi.stubEnv("SUPABASE_SECRET_KEY", "");
    expect(repository().kind).toBe("memory");
    vi.stubEnv("SUPABASE_SECRET_KEY", "test-secret-key");
    vi.stubEnv("DATA_BACKEND", "memory");
    expect(repository().kind).toBe("memory");
  });

  it("refuses a change made outside a request context", () => {
    expect(() => mutate(() => undefined)).toThrow(/outside a request context/);
  });
});

describe("database backend through the routes", () => {
  it("seeds the same data the memory store starts with, and reports it in health", async () => {
    expect(heroReports()).toBe(40);
    expect(fake.tables.cases).toHaveLength(18);
    expect((fake.tables.cases ?? []).every((row) => row.is_demo === true)).toBe(
      true,
    );
    const health = await call<{ store: Record<string, unknown> }>(
      healthRoute(),
    );
    expect(health.data?.store).toMatchObject({
      kind: "supabase",
      cases: 18,
      signals: 51,
      hero_case_reports: 40,
    });
    const changes = await call<{ version: number }>(changesRoute());
    expect(changes.data?.version).toBe(fake.version);
  });

  it("saves a citizen report and bumps the version screens watch", async () => {
    const before = (await readChanges()).version;
    const first = await call<ReportResponse>(
      reportRoute(
        apiRequest("/api/verify/report", {
          body: { text: HERO_SMS_EN, consent: true },
        }),
        {},
      ),
    );
    expect(first.data).toMatchObject({
      case_ref: "BRH-2026-0107",
      report_count: 41,
    });
    expect(heroReports()).toBe(41);
    expect((await readChanges()).version).toBeGreaterThan(before);
    // The new signal has an id from this request's own block, above the memory store's range.
    const created = (fake.tables.signals ?? []).filter(
      (row) =>
        !String(row.id).startsWith("sig-0") &&
        String(row.id).startsWith("sig-"),
    );
    expect(
      created.some((row) => Number(String(row.id).split("-")[1]) > 2000),
    ).toBe(true);

    const detail = await call<CaseDetail>(caseRoute(apiRequest("/c"), hero));
    expect(detail.data?.report_count).toBe(41);
    // Nothing was kept in the memory store.
    expect(
      getStore().signals.filter((row) => row.case_id === HERO_CASE_ID),
    ).toHaveLength(40);
  });

  it("reuses its cached copy while the database revision is unchanged", async () => {
    await call(caseRoute(apiRequest("/c"), hero));
    fake.calls = [];
    const again = await call<CaseDetail>(caseRoute(apiRequest("/c"), hero));
    expect(again.data?.ref).toBe("BRH-2026-0107");
    expect(fake.calls).toEqual(["burhan_snapshot"]);
  });

  it("stores every investigation event and the finished report", async () => {
    const response = await investigationRoute(
      apiRequest("/api/command/investigations", {
        body: {
          target: "fujairah-refund.com",
          case_id: HERO_CASE_ID,
          replay_speed: 0,
        },
      }),
      {},
    );
    const id = response.headers.get("x-investigation-id") ?? "";
    const text = await response.text();
    await settle();
    const sent = text
      .split("\n")
      .filter((line) => line.startsWith("data: ")).length;
    expect(sent).toBeGreaterThan(5);
    const stored = await call<InvestigationDetail>(
      investigationGetRoute(apiRequest("/i"), params({ id })),
    );
    expect(stored.data?.status).toBe("completed");
    expect(stored.data?.events).toHaveLength(sent);
    expect(
      (fake.tables.investigation_events ?? []).filter(
        (row) => row.investigation_id === id,
      ),
    ).toHaveLength(sent);
  });

  it("walks findings, takedowns and the partner response, and the case ends in monitoring", async () => {
    const run = await investigationRoute(
      apiRequest("/api/command/investigations", {
        body: {
          target: "fujairah-refund.com",
          case_id: HERO_CASE_ID,
          replay_speed: 0,
        },
      }),
      {},
    );
    await run.text();
    await settle();
    expect(
      (await call(findingsRoute(apiRequest("/f", { method: "POST" }), hero)))
        .status,
    ).toBe(200);
    const drafted = await call<{ requests: unknown[] }>(
      takedownsRoute(apiRequest("/t", { method: "POST" }), hero),
    );
    expect(drafted.data?.requests).toHaveLength(4);
    expect(
      (await call(sendAllRoute(apiRequest("/s", { method: "POST" }), hero)))
        .status,
    ).toBe(200);
    const respond = (action: string) =>
      call(
        respondRoute(
          apiRequest("/r", { persona: "partner-hosting", body: { action } }),
          params({ id: "td-0107-hosting" }),
        ),
      );
    expect((await respond("received")).status).toBe(200);
    expect((await respond("action_taken")).status).toBe(200);
    const heroRow = (fake.tables.cases ?? []).find(
      (row) => row.id === HERO_CASE_ID,
    );
    expect(heroRow).toMatchObject({ status: "monitoring" });
    expect(heroRow?.neutralized_at).toBeTruthy();
    const detail = await call<CaseDetail>(caseRoute(apiRequest("/c"), hero));
    expect(detail.data?.status).toBe("monitoring");
  });

  it("reset deletes only demo rows and reseeds", async () => {
    fake.tables.audit_log = [
      {
        id: "aud-real",
        actor: "someone",
        action: "kept",
        object_type: "x",
        object_id: "y",
        is_demo: false,
      },
    ];
    await call(
      reportRoute(
        apiRequest("/api/verify/report", {
          body: { text: HERO_SMS_EN, consent: true },
        }),
        {},
      ),
    );
    expect(heroReports()).toBe(41);
    const reset = await call<{ version: number }>(
      resetRoute(apiRequest("/api/demo/reset", { body: { token: TOKEN } }), {}),
    );
    expect(reset.status).toBe(200);
    expect(heroReports()).toBe(40);
    expect(fake.tables.audit_log).toEqual([
      expect.objectContaining({ id: "aud-real" }),
    ]);
    expect(reset.data?.version).toBe(fake.version);
  });

  it("answers with a plain error when the database cannot be reached", async () => {
    fake.failNext = "burhan_snapshot";
    const response = await call(caseRoute(apiRequest("/c"), hero));
    expect(response.status).toBe(500);
    expect(response.error?.message).toMatch(/database is not reachable/);
  });

  it("two requests that change different columns of one row keep both changes", async () => {
    const a = await openSession();
    const b = await openSession();
    await runInContext(a, async () => {
      mutate((store) => {
        const row = store.cases.find((item) => item.id === "case-0106");
        if (row) row.owner_name = "Aisha";
      });
      await a.flush();
    });
    await runInContext(b, async () => {
      mutate((store) => {
        const row = store.cases.find((item) => item.id === "case-0106");
        if (row) row.severity = "high";
      });
      await b.flush();
    });
    expect(
      (fake.tables.cases ?? []).find((row) => row.id === "case-0106"),
    ).toMatchObject({
      owner_name: "Aisha",
      severity: "high",
    });
  });
});
