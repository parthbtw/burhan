import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  caseStatusSchema,
  channelTypeSchema,
  demoRoleSchema,
  graphEdgeSchema,
  indicatorStatusSchema,
  indicatorTypeSchema,
  inputTypeSchema,
  lookalikeRiskSchema,
  partnerTypeSchema,
  sealResultSchema,
  severitySchema,
  signalSourceSchema,
  takedownRequestTypeSchema,
  takedownStatusSchema,
  verdictSchema,
} from "@/lib/contracts";
import { seed } from "@/lib/demo/seed";
import type { DemoData } from "@/lib/demo/types";
import {
  diff,
  fingerprints,
  fromDbTables,
  TABLES,
  toDbTables,
  type DbTables,
} from "@/lib/supabase/schema";
import { DEMO_NOW } from "./helpers";

const MIGRATIONS = fileURLToPath(
  new URL("../../../supabase/migrations/", import.meta.url),
);
const sql = readdirSync(MIGRATIONS)
  .filter((file) => file.endsWith(".sql"))
  .sort()
  .map((file) => readFileSync(MIGRATIONS + file, "utf8"))
  .join("\n");

// Column name to SQL type, for every create table in the migrations.
function migrationTables(): Map<string, Map<string, string>> {
  const tables = new Map<string, Map<string, string>>();
  for (const match of sql.matchAll(
    /create table public\.(\w+) \(([\s\S]*?)\n\);/g,
  )) {
    const columns = new Map<string, string>();
    for (const raw of match[2].split("\n")) {
      const line = raw.trim();
      if (
        !line ||
        line.startsWith("--") ||
        /^(unique \(|primary key \(|check \(|event_type in|\))/.test(line)
      ) {
        continue;
      }
      const column = /^([a-z_][a-z0-9_]*)\s+([a-z_.]+(?:\[\])?)/.exec(line);
      if (column) columns.set(column[1], column[2]);
    }
    tables.set(match[1], columns);
  }
  return tables;
}

function migrationEnums(): Map<string, string[]> {
  const enums = new Map<string, string[]>();
  for (const match of sql.matchAll(
    /create type public\.(\w+) as enum \(([\s\S]*?)\);/g,
  )) {
    enums.set(
      match[1],
      [...match[2].matchAll(/'([^']+)'/g)].map((value) => value[1]),
    );
  }
  return enums;
}

const KIND_TYPES: Record<string, (type: string) => boolean> = {
  text: (type) => type === "text" || type.startsWith("public."),
  ts: (type) => type === "timestamptz",
  num: (type) => ["numeric", "integer", "bigint", "smallint"].includes(type),
  bool: (type) => type === "boolean",
  json: (type) => type === "jsonb",
  array: (type) => type === "text[]",
};

// What PostgREST and to_jsonb hand back: timestamps with +00:00, extra columns, row_seq.
function asDatabaseWouldReturn(tables: DbTables): DbTables {
  const out: DbTables = {};
  for (const [table, rows] of Object.entries(tables)) {
    const spec = TABLES.find((item) => item.table === table);
    out[table] = rows.map((row, index) => {
      const copy: Record<string, unknown> = {
        ...row,
        row_seq: index + 1,
        metadata: {},
      };
      for (const [column, kind] of Object.entries(spec?.columns ?? {})) {
        const value = copy[column];
        if (kind === "ts" && typeof value === "string") {
          copy[column] = value
            .replace(".000Z", "+00:00")
            .replace("Z", "+00:00");
        }
      }
      return JSON.parse(JSON.stringify(copy)) as Record<string, unknown>;
    });
  }
  return out;
}

describe("database schema and the demo store", () => {
  const data = seed(DEMO_NOW);

  it("maps every array of the store to exactly one table", () => {
    const storeKeys = Object.entries(data)
      .filter(([, value]) => Array.isArray(value))
      .map(([key]) => key)
      .sort();
    expect(TABLES.map((spec) => spec.key).sort()).toEqual(storeKeys);
    expect(new Set(TABLES.map((spec) => spec.table)).size).toBe(TABLES.length);
  });

  it("lists exactly the fields the seeded rows have", () => {
    for (const spec of TABLES) {
      const rows = data[spec.key] as unknown as Array<Record<string, unknown>>;
      if (!rows.length) continue;
      const expected = Object.keys(spec.columns);
      if (spec.child) expected.push(spec.child.field);
      for (const row of rows) {
        expect(Object.keys(row).sort(), spec.key).toEqual(expected.sort());
      }
    }
  });

  it("matches the migration: every column exists with a type of the right kind", () => {
    const tables = migrationTables();
    for (const spec of TABLES) {
      const columns = tables.get(spec.table);
      expect(columns, spec.table).toBeDefined();
      for (const [column, kind] of Object.entries(spec.columns)) {
        const type = columns?.get(column);
        expect(type, `${spec.table}.${column}`).toBeDefined();
        expect(
          KIND_TYPES[kind](type as string),
          `${spec.table}.${column} is ${type}`,
        ).toBe(true);
      }
      expect(columns?.get("is_demo"), `${spec.table}.is_demo`).toBe("boolean");
      expect(columns?.get("row_seq"), `${spec.table}.row_seq`).toBe("bigint");
      if (spec.child) {
        const child = tables.get(spec.child.table);
        expect(child?.has(spec.child.parentColumn)).toBe(true);
        expect(child?.has(spec.child.valueColumn)).toBe(true);
        expect(child?.has("position")).toBe(true);
        expect(child?.has("is_demo")).toBe(true);
      }
    }
  });

  it("only keeps timestamps as timestamptz when the store writes them with toISOString", () => {
    for (const spec of TABLES) {
      const rows = data[spec.key] as unknown as Array<Record<string, unknown>>;
      for (const [column, kind] of Object.entries(spec.columns)) {
        if (kind !== "ts") continue;
        for (const row of rows) {
          const value = row[column];
          if (value === null) continue;
          expect(
            new Date(value as string).toISOString(),
            `${spec.key}.${column}`,
          ).toBe(value);
        }
      }
    }
  });

  it("enables Row Level Security on every table, with a policy only on app_changes", () => {
    const tables = [...migrationTables().keys()];
    for (const table of tables) {
      expect(sql, table).toContain(
        `alter table public.${table} enable row level security;`,
      );
    }
    const policies = [
      ...sql.matchAll(/create policy "[^"]+"\s+on public\.(\w+)/g),
    ].map((match) => match[1]);
    expect(policies).toEqual(["app_changes"]);
    expect(sql).toContain(
      "alter publication supabase_realtime add table public.app_changes;",
    );
    expect(sql).toMatch(
      /revoke all on function public\.burhan_snapshot\(bigint\) from public, anon, authenticated;/,
    );
  });

  it("uses the same enum values as the zod contracts", () => {
    const enums = migrationEnums();
    const expected: Record<string, readonly string[]> = {
      channel_type: channelTypeSchema.options,
      indicator_type: indicatorTypeSchema.options,
      indicator_status: indicatorStatusSchema.options,
      verdict: verdictSchema.options,
      signal_source: signalSourceSchema.options,
      case_status: caseStatusSchema.options,
      severity: severitySchema.options,
      takedown_status: takedownStatusSchema.options,
      takedown_request_type: takedownRequestTypeSchema.options,
      partner_type: partnerTypeSchema.options,
      lookalike_risk: lookalikeRiskSchema.options,
      demo_role: demoRoleSchema.options,
      input_type: inputTypeSchema.options,
      seal_result: sealResultSchema.options,
      link_relation: graphEdgeSchema.shape.relation.options,
    };
    for (const [name, values] of Object.entries(expected)) {
      expect(enums.get(name), name).toEqual([...values]);
    }
  });

  it("writes only demo rows, and every reference in the seed points at a seeded row", () => {
    const tables = toDbTables(data);
    for (const rows of Object.values(tables)) {
      for (const row of rows) expect(row.is_demo).toBe(true);
    }
    const ids = (table: string) =>
      new Set((tables[table] ?? []).map((row) => row.id));
    const refs: Array<[string, string, string]> = [
      ["official_channels", "entity_id", "entities"],
      ["demo_users", "partner_id", "partners"],
      ["demo_users", "entity_id", "entities"],
      ["cases", "impersonated_entity_id", "entities"],
      ["signals", "case_id", "cases"],
      ["signal_indicators", "signal_id", "signals"],
      ["signal_indicators", "indicator_id", "indicators"],
      ["case_indicators", "case_id", "cases"],
      ["case_indicators", "indicator_id", "indicators"],
      ["case_events", "case_id", "cases"],
      ["takedown_requests", "case_id", "cases"],
      ["takedown_requests", "partner_id", "partners"],
      ["takedown_requests", "indicator_id", "indicators"],
      ["takedown_events", "request_id", "takedown_requests"],
      ["lookalike_domains", "entity_id", "entities"],
      ["alerts", "case_id", "cases"],
      ["seals", "entity_id", "entities"],
      ["seal_verifications", "seal_id", "seals"],
    ];
    for (const [table, column, target] of refs) {
      const known = ids(target);
      for (const row of tables[table] ?? []) {
        if (row[column] === null) continue;
        expect(
          known.has(row[column]),
          `${table}.${column} = ${String(row[column])}`,
        ).toBe(true);
      }
    }
  });

  it("reads back exactly what it wrote", () => {
    const back = fromDbTables(asDatabaseWouldReturn(toDbTables(data)));
    const tables: Partial<DemoData> = { ...data };
    delete tables.seeded_at;
    expect(back).toEqual(tables);
  });
});

describe("change detection", () => {
  const fresh = (): DemoData => seed(DEMO_NOW);

  it("writes nothing when nothing changed", () => {
    const data = fresh();
    expect(diff(fingerprints(data), data).ops).toEqual([]);
  });

  it("updates only the changed columns of an existing row", () => {
    const data = fresh();
    const baseline = fingerprints(data);
    const hero = data.cases.find((row) => row.id === "case-0107");
    if (!hero) throw new Error("hero case missing");
    hero.status = "action";
    hero.action_started_at = DEMO_NOW.toISOString();
    const { ops, changedTables } = diff(baseline, data);
    expect(changedTables).toEqual(["cases"]);
    expect(ops).toEqual([
      {
        op: "update",
        table: "cases",
        rows: [
          {
            id: "case-0107",
            status: "action",
            action_started_at: DEMO_NOW.toISOString(),
          },
        ],
      },
    ]);
  });

  it("inserts new rows whole, with their child rows", () => {
    const data = fresh();
    const baseline = fingerprints(data);
    data.investigations.push({
      id: "inv-2001",
      case_id: "case-0107",
      target: "fujairah-refund.com",
      mode: "replay",
      status: "running",
      report: null,
      replay_source: null,
      started_at: DEMO_NOW.toISOString(),
      completed_at: null,
      events: [{ event: "done", investigation_id: "inv-2001", mode: "replay" }],
      findings_applied_at: null,
    });
    const first = diff(baseline, data);
    expect(first.ops.map((op) => `${op.op}:${op.table}`)).toEqual([
      "upsert:investigations",
      "upsert:investigation_events",
    ]);
    const inserted = first.ops[0];
    expect(inserted.op === "upsert" && inserted.rows[0]).toMatchObject({
      id: "inv-2001",
      is_demo: true,
    });
    expect(inserted.op === "upsert" && "events" in inserted.rows[0]).toBe(
      false,
    );

    // A later event replaces the child rows of that run only.
    data.investigations[0].events.push({
      event: "done",
      investigation_id: "inv-2001",
      mode: "replay",
    });
    const second = diff(first.next, data);
    expect(second.ops).toEqual([
      {
        op: "delete_where",
        table: "investigation_events",
        column: "investigation_id",
        values: ["inv-2001"],
      },
      {
        op: "upsert",
        table: "investigation_events",
        rows: [
          expect.objectContaining({
            investigation_id: "inv-2001",
            position: 0,
          }),
          expect.objectContaining({
            investigation_id: "inv-2001",
            position: 1,
          }),
        ],
      },
    ]);
  });

  it("deletes rows that disappeared", () => {
    const data = fresh();
    const baseline = fingerprints(data);
    data.caseIndicators = data.caseIndicators.filter(
      (row) => row.case_id !== "case-0106",
    );
    expect(diff(baseline, data).ops).toEqual([
      {
        op: "delete_keys",
        table: "case_indicators",
        keys: [
          { case_id: "case-0106", indicator_id: "sms_sender:FUJFIN-INFO" },
        ],
      },
    ]);
  });
});
