// How each array of the demo store maps to a database table (supabase/migrations).
// The same rows live in both backends: this file converts between the store's row objects
// and database rows, and works out which rows a request changed.
// Pure module: no network, no secrets, safe for tests and scripts.
import type { DemoData } from "@/lib/demo/types";

// text: stored as is. ts: timestamptz, read back as an ISO string with milliseconds and Z
// (the format toISOString() writes). num, bool, json and array come back from JSON unchanged.
export type ColumnKind = "text" | "ts" | "num" | "bool" | "json" | "array";

// A store field holding a list that the database keeps as child rows, in order.
export interface ChildSpec {
  field: string;
  table: string;
  parentColumn: string;
  valueColumn: string;
  // Child rows are unique per parent and value (the child table's primary key).
  unique: boolean;
}

export type StoreTableKey = {
  [K in keyof DemoData]: DemoData[K] extends unknown[] ? K : never;
}[keyof DemoData];

export interface TableSpec {
  key: StoreTableKey;
  table: string;
  pk: string[];
  columns: Record<string, ColumnKind>;
  child?: ChildSpec;
}

const T = "text" as const;
const TS = "ts" as const;
const N = "num" as const;
const B = "bool" as const;
const J = "json" as const;
const A = "array" as const;

// In the order the seed is written (parents before children).
export const TABLES: TableSpec[] = [
  {
    key: "entities",
    table: "entities",
    pk: ["id"],
    columns: {
      id: T,
      slug: T,
      name_en: T,
      name_ar: T,
      short_name_en: T,
      short_name_ar: T,
      emirate: T,
      entity_type: T,
      website_url: T,
      seal_adopted: B,
      is_pilot: B,
      source_url: T,
      verified_at: T,
      aliases: A,
      is_demo: B,
    },
  },
  {
    key: "channels",
    table: "official_channels",
    pk: ["id"],
    columns: {
      id: T,
      entity_id: T,
      channel_type: T,
      value: T,
      display_value: T,
      label_en: T,
      label_ar: T,
      platform: T,
      status: T,
      owner_name: T,
      owner_role: T,
      source_url: T,
      verified_at: T,
      is_placeholder: B,
      renewal_due_at: T,
      is_demo: B,
      created_at: TS,
      updated_at: TS,
    },
  },
  {
    key: "partners",
    table: "partners",
    pk: ["id"],
    columns: {
      id: T,
      name: T,
      partner_type: T,
      is_simulated: B,
      on_burhan: B,
      abuse_contact: T,
      request_format: T,
      sla_hours: N,
      is_demo: B,
    },
  },
  {
    key: "demoUsers",
    table: "demo_users",
    pk: ["id"],
    columns: {
      id: T,
      display_name: T,
      title: T,
      initials: T,
      role: T,
      partner_id: T,
      entity_id: T,
    },
  },
  {
    key: "indicators",
    table: "indicators",
    pk: ["id"],
    columns: {
      id: T,
      type: T,
      value: T,
      display_value: T,
      status: T,
      risk_score: N,
      first_seen_at: TS,
      first_live_at: TS,
      last_seen_at: TS,
      confirmed_at: TS,
      confirmed_by: T,
      neutralized_at: TS,
      is_demo: B,
      created_at: TS,
      updated_at: TS,
    },
  },
  {
    key: "indicatorLinks",
    table: "indicator_links",
    pk: ["id"],
    columns: { id: T, source_id: T, target_id: T, relation: T, created_at: TS },
  },
  {
    key: "cases",
    table: "cases",
    pk: ["id"],
    columns: {
      id: T,
      ref: T,
      title: T,
      summary: T,
      status: T,
      severity: T,
      risk_score: N,
      impersonated_entity_id: T,
      owner_name: T,
      first_seen_at: TS,
      first_live_at: TS,
      identified_at: TS,
      action_started_at: TS,
      neutralized_at: TS,
      closed_at: TS,
      sla_due_at: TS,
      seed_report_count: N,
      is_demo: B,
      created_at: TS,
      updated_at: TS,
    },
  },
  {
    key: "signals",
    table: "signals",
    pk: ["id"],
    columns: {
      id: T,
      source: T,
      channel_type: T,
      content_hash: T,
      content_redacted: T,
      language: T,
      sender_input: T,
      verdict_at_submit: T,
      risk_score: N,
      anonymous: B,
      consent: B,
      contact_provided: B,
      tracking_code: T,
      case_id: T,
      is_demo: B,
      created_at: TS,
    },
    child: {
      field: "indicator_ids",
      table: "signal_indicators",
      parentColumn: "signal_id",
      valueColumn: "indicator_id",
      unique: true,
    },
  },
  {
    key: "caseIndicators",
    table: "case_indicators",
    pk: ["case_id", "indicator_id"],
    columns: { case_id: T, indicator_id: T, role: T },
  },
  {
    key: "caseEvents",
    table: "case_events",
    pk: ["id"],
    columns: {
      id: T,
      case_id: T,
      actor_role: T,
      actor_name: T,
      event_type: T,
      from_status: T,
      to_status: T,
      note: T,
      created_at: TS,
    },
  },
  {
    key: "investigations",
    table: "investigations",
    pk: ["id"],
    columns: {
      id: T,
      case_id: T,
      target: T,
      mode: T,
      status: T,
      report: J,
      replay_source: T,
      started_at: TS,
      completed_at: TS,
      findings_applied_at: TS,
    },
    child: {
      field: "events",
      table: "investigation_events",
      parentColumn: "investigation_id",
      valueColumn: "event",
      unique: false,
    },
  },
  {
    key: "evidencePacks",
    table: "evidence_packs",
    pk: ["id"],
    columns: {
      id: T,
      case_id: T,
      version: N,
      content: J,
      sha256: T,
      created_by: T,
      created_at: TS,
    },
  },
  {
    key: "custodyEvents",
    table: "custody_events",
    pk: ["id"],
    columns: {
      id: T,
      evidence_pack_id: T,
      action: T,
      actor: T,
      sha256: T,
      note: T,
      created_at: TS,
    },
  },
  {
    key: "takedowns",
    table: "takedown_requests",
    pk: ["id"],
    columns: {
      id: T,
      case_id: T,
      partner_id: T,
      indicator_id: T,
      target_ids: A,
      request_type: T,
      status: T,
      summary: T,
      payload: J,
      evidence_pack_id: T,
      approved_by: T,
      sent_at: TS,
      acknowledged_at: TS,
      actioned_at: TS,
      verified_offline_at: TS,
      reason: T,
      is_demo: B,
      created_at: TS,
      updated_at: TS,
    },
  },
  {
    key: "takedownEvents",
    table: "takedown_events",
    pk: ["id"],
    columns: {
      id: T,
      request_id: T,
      actor_role: T,
      actor_name: T,
      event: T,
      note: T,
      created_at: TS,
    },
  },
  {
    key: "lookalikes",
    table: "lookalike_domains",
    pk: ["id"],
    columns: {
      id: T,
      entity_id: T,
      official_domain: T,
      candidate: T,
      fuzzer: T,
      similarity: N,
      registered: B,
      registered_at: TS,
      registrar: T,
      has_dns: B,
      has_mx: B,
      has_website: B,
      has_cert: B,
      cert_first_seen_at: TS,
      page_title: T,
      risk: T,
      defensive_flag: B,
      status_history: J,
      first_detected_at: TS,
      last_checked_at: TS,
      is_demo: B,
    },
  },
  {
    key: "alerts",
    table: "alerts",
    pk: ["id"],
    columns: {
      id: T,
      case_id: T,
      title_en: T,
      title_ar: T,
      body_en: T,
      body_ar: T,
      emirate: T,
      service: T,
      status: T,
      ai_generated: B,
      approved_by: T,
      published_at: TS,
      is_demo: B,
      created_at: TS,
    },
  },
  {
    key: "seals",
    table: "seals",
    pk: ["id"],
    columns: {
      id: T,
      code: T,
      entity_id: T,
      channel: T,
      sender_id: T,
      display_text: T,
      sealed_text: T,
      message_hash: T,
      recipient_hash: T,
      issued_by: T,
      issued_at: TS,
      expires_at: TS,
      status: T,
      verify_count: N,
      last_verified_at: TS,
      is_demo: B,
    },
  },
  {
    key: "sealVerifications",
    table: "seal_verifications",
    pk: ["id"],
    columns: {
      id: T,
      seal_id: T,
      code_input: T,
      result: T,
      text_hash: T,
      sender_input: T,
      created_at: TS,
    },
  },
  {
    key: "checks",
    table: "checks",
    pk: ["id"],
    columns: {
      id: T,
      created_at: TS,
      input_type: T,
      verdict: T,
      risk_score: N,
      indicator_hashes: A,
      language: T,
      is_demo: B,
    },
  },
  {
    key: "feedback",
    table: "check_feedback",
    pk: ["id"],
    columns: {
      id: T,
      check_id: T,
      verdict: T,
      choice: T,
      note: T,
      text: T,
      created_at: TS,
    },
  },
  {
    key: "dataSources",
    table: "open_data_sources",
    pk: ["id"],
    columns: {
      id: T,
      name: T,
      portal: T,
      url: T,
      publisher: T,
      coverage: T,
      last_updated: T,
      retrieved_at: T,
      used_for: T,
      license_note: T,
      status: T,
    },
  },
  {
    key: "kpiBaselines",
    table: "kpi_baselines",
    pk: ["metric"],
    columns: { metric: T, value_hours: N, label: T, source_note: T },
  },
  {
    key: "auditLog",
    table: "audit_log",
    pk: ["id"],
    columns: {
      id: T,
      actor: T,
      action: T,
      object_type: T,
      object_id: T,
      created_at: TS,
    },
  },
];

export type DbRow = Record<string, unknown>;
export type DbTables = Record<string, DbRow[]>;
type StoreRow = Record<string, unknown>;

function rowsOf(data: DemoData, key: StoreTableKey): StoreRow[] {
  return data[key] as unknown as StoreRow[];
}

// A store row as a database row: only the spec's columns, and is_demo always true
// (everything the demo store holds is simulated demo data).
export function toDbRow(spec: TableSpec, row: StoreRow): DbRow {
  const out: DbRow = {};
  for (const column of Object.keys(spec.columns)) {
    const value = row[column];
    out[column] = value === undefined ? null : value;
  }
  out.is_demo = true;
  return out;
}

export function childRows(spec: TableSpec, row: StoreRow): DbRow[] {
  const child = spec.child;
  if (!child) return [];
  const values = (row[child.field] as unknown[] | undefined) ?? [];
  const seen = new Set<string>();
  const out: DbRow[] = [];
  values.forEach((value) => {
    if (child.unique) {
      const key = String(value);
      if (seen.has(key)) return;
      seen.add(key);
    }
    out.push({
      [child.parentColumn]: row[spec.pk[0]],
      position: out.length,
      [child.valueColumn]: value,
      is_demo: true,
    });
  });
  return out;
}

function isoOrNull(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? String(value) : date.toISOString();
}

function fromDbValue(kind: ColumnKind, value: unknown): unknown {
  if (value === undefined) return null;
  if (kind === "ts") return isoOrNull(value);
  if (kind === "num" && typeof value === "string") return Number(value);
  return value;
}

// Database rows back to store rows. Columns the store does not know (row_seq, metadata,
// generated copies) are dropped; is_demo is kept only where the store row type has it.
export function fromDbTables(tables: DbTables): Omit<DemoData, "seeded_at"> {
  const out: Record<string, StoreRow[]> = {};
  for (const spec of TABLES) {
    const children = new Map<
      string,
      Array<{ position: number; value: unknown }>
    >();
    if (spec.child) {
      for (const row of tables[spec.child.table] ?? []) {
        const parent = String(row[spec.child.parentColumn]);
        const list = children.get(parent) ?? [];
        list.push({
          position: Number(row.position),
          value: row[spec.child.valueColumn],
        });
        children.set(parent, list);
      }
    }
    out[spec.key] = (tables[spec.table] ?? []).map((row) => {
      const storeRow: StoreRow = {};
      for (const [column, kind] of Object.entries(spec.columns)) {
        storeRow[column] = fromDbValue(kind, row[column]);
      }
      if ("is_demo" in spec.columns) storeRow.is_demo = true;
      if (spec.child) {
        storeRow[spec.child.field] = (
          children.get(String(row[spec.pk[0]])) ?? []
        )
          .sort((a, b) => a.position - b.position)
          .map((item) => item.value);
      }
      return storeRow;
    });
  }
  return out as unknown as Omit<DemoData, "seeded_at">;
}

// The whole store as database tables (used for the seed and for reset).
export function toDbTables(data: DemoData): DbTables {
  const out: DbTables = {};
  for (const spec of TABLES) {
    const rows = rowsOf(data, spec.key);
    out[spec.table] = rows.map((row) => toDbRow(spec, row));
    if (spec.child)
      out[spec.child.table] = rows.flatMap((row) => childRows(spec, row));
  }
  return out;
}

// Diffing. The baseline keeps every column of every row as JSON text, so a request writes only
// the columns it changed. Two requests that touch different fields of the same row (an
// investigation finishing while a partner acts on the case) then never undo each other.

type RowPrint = string[];
export type Fingerprints = Map<string, Map<string, RowPrint>>;

function pkOf(spec: TableSpec, row: StoreRow): string {
  return spec.pk.map((column) => String(row[column])).join("\u0000");
}

function printRow(spec: TableSpec, row: StoreRow): RowPrint {
  const print = Object.keys(spec.columns).map((column) =>
    JSON.stringify(row[column] ?? null),
  );
  if (spec.child) print.push(JSON.stringify(row[spec.child.field] ?? []));
  return print;
}

export function fingerprints(data: DemoData): Fingerprints {
  const out: Fingerprints = new Map();
  for (const spec of TABLES) {
    const table = new Map<string, RowPrint>();
    for (const row of rowsOf(data, spec.key))
      table.set(pkOf(spec, row), printRow(spec, row));
    out.set(spec.key, table);
  }
  return out;
}

export type ApplyOp =
  | { op: "upsert"; table: string; rows: DbRow[] }
  | { op: "update"; table: string; rows: DbRow[] }
  | { op: "delete_keys"; table: string; keys: DbRow[] }
  | { op: "delete_where"; table: string; column: string; values: unknown[] };

export interface Diff {
  ops: ApplyOp[];
  next: Fingerprints;
  changedTables: string[];
}

// The operations that turn the baseline into the current data, and the new baseline.
// New rows are inserted whole; existing rows get an update of the changed columns only,
// grouped by the set of columns that changed.
export function diff(baseline: Fingerprints, data: DemoData): Diff {
  const ops: ApplyOp[] = [];
  const next: Fingerprints = new Map();
  const changedTables: string[] = [];
  for (const spec of TABLES) {
    const columns = Object.keys(spec.columns);
    const before = baseline.get(spec.key) ?? new Map<string, RowPrint>();
    const after = new Map<string, RowPrint>();
    const added: StoreRow[] = [];
    const updates = new Map<string, DbRow[]>();
    const childChanged: StoreRow[] = [];
    for (const row of rowsOf(data, spec.key)) {
      const key = pkOf(spec, row);
      const print = printRow(spec, row);
      after.set(key, print);
      const old = before.get(key);
      if (!old) {
        added.push(row);
        continue;
      }
      const changed = columns.filter(
        (column, i) => old[i] !== print[i] && !spec.pk.includes(column),
      );
      if (changed.length) {
        const update: DbRow = {};
        for (const column of spec.pk) update[column] = row[column];
        for (const column of changed) update[column] = row[column] ?? null;
        const group = changed.join(",");
        updates.set(group, [...(updates.get(group) ?? []), update]);
      }
      if (spec.child && old[columns.length] !== print[columns.length])
        childChanged.push(row);
    }
    const removed: DbRow[] = [];
    for (const key of before.keys()) {
      if (after.has(key)) continue;
      const parts = key.split("\u0000");
      removed.push(
        Object.fromEntries(spec.pk.map((column, i) => [column, parts[i]])),
      );
    }
    next.set(spec.key, after);
    if (
      !added.length &&
      !updates.size &&
      !childChanged.length &&
      !removed.length
    )
      continue;
    changedTables.push(spec.table);
    if (removed.length)
      ops.push({ op: "delete_keys", table: spec.table, keys: removed });
    if (added.length) {
      ops.push({
        op: "upsert",
        table: spec.table,
        rows: added.map((row) => toDbRow(spec, row)),
      });
    }
    for (const rows of updates.values())
      ops.push({ op: "update", table: spec.table, rows });
    if (spec.child) {
      const replaced = [...added, ...childChanged];
      if (childChanged.length) {
        ops.push({
          op: "delete_where",
          table: spec.child.table,
          column: spec.child.parentColumn,
          values: childChanged.map((row) => row[spec.pk[0]]),
        });
      }
      const kids = replaced.flatMap((row) => childRows(spec, row));
      if (kids.length)
        ops.push({ op: "upsert", table: spec.child.table, rows: kids });
    }
  }
  return { ops, next, changedTables };
}
