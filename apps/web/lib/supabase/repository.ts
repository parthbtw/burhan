import "server-only";
// The database backend of the demo store (Supabase Postgres).
//
// Each request loads one consistent copy of the demo data (burhan_snapshot), runs the same
// domain code as the memory store on it, and writes back only the columns it changed
// (burhan_apply). A copy the server already holds is reused while the database revision is
// unchanged, so most reads move only a few bytes.
import type { DataContext } from "@/lib/demo/context";
import { STORE_SHAPE, type DemoStore } from "@/lib/demo/store";
import type { DemoData } from "@/lib/demo/types";
import { logger } from "@/lib/logger";
import {
  diff,
  fingerprints,
  fromDbTables,
  TABLES,
  toDbTables,
  type DbTables,
  type Fingerprints,
} from "./schema";
import { rpc } from "./server";

type Tables = Omit<DemoData, "seeded_at">;

interface SnapshotResult {
  revision: number;
  version: number;
  seeded_at: string;
  id_block: number;
  tables: DbTables | null;
}

interface ApplyResult {
  revision: number;
  version: number;
}

interface CachedCopy {
  revision: number;
  tables: Tables;
}

const CACHE_KEY = Symbol.for("burhan.supabase.snapshot");
type GlobalWithCache = typeof globalThis & { [CACHE_KEY]?: CachedCopy | null };

function cache(): CachedCopy | null {
  return (globalThis as GlobalWithCache)[CACHE_KEY] ?? null;
}

function setCache(copy: CachedCopy | null): void {
  (globalThis as GlobalWithCache)[CACHE_KEY] = copy;
}

function tablesOf(store: DemoStore): Tables {
  return Object.fromEntries(
    TABLES.map((spec) => [spec.key, store[spec.key]]),
  ) as unknown as Tables;
}

// Every id block holds 1000 ids per prefix. Block 1 gives ids 2001 to 2999, above the seed
// ids and the memory store's 1001 range.
const ID_BLOCK = 1000;

export class DatabaseSession implements DataContext {
  store: DemoStore;
  private baseline: Fingerprints;
  private revision: number;
  private bumps = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private chain: Promise<void> = Promise.resolve();
  private failure: unknown = null;

  constructor(store: DemoStore, revision: number) {
    this.store = store;
    this.revision = revision;
    this.baseline = fingerprints(store);
  }

  changed(bump: boolean): void {
    if (bump) this.bumps += 1;
    if (this.timer) return;
    // Changes made in the same tick go to the database together.
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.enqueue();
    }, 0);
  }

  private enqueue(): Promise<void> {
    this.chain = this.chain
      .then(() => this.commit())
      .catch((error: unknown) => {
        this.failure = error;
        logger.error("database write failed", {
          error: error instanceof Error ? error.message : "unknown",
        });
      });
    return this.chain;
  }

  // Writes everything changed so far. Throws if any write of this request failed.
  async flush(): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    await this.enqueue();
    if (this.failure) {
      const failure = this.failure;
      this.failure = null;
      throw failure;
    }
  }

  private async commit(): Promise<void> {
    const { ops, next, changedTables } = diff(this.baseline, this.store);
    const bump = this.bumps > 0;
    this.bumps = 0;
    if (!ops.length && !bump) return;
    this.baseline = next;
    const result = await rpc<ApplyResult>("burhan_apply", {
      p_ops: ops,
      p_bump: bump,
      p_scope: changedTables.join(",").slice(0, 40) || "data",
    });
    this.store.version = Number(result.version);
    const revision = Number(result.revision);
    // Nobody else wrote in between, so this copy is exactly the database at the new revision.
    setCache(
      revision === this.revision + 1
        ? { revision, tables: structuredClone(tablesOf(this.store)) }
        : null,
    );
    this.revision = revision;
  }
}

export async function openSession(): Promise<DatabaseSession> {
  const cached = cache();
  const snapshot = await rpc<SnapshotResult>("burhan_snapshot", {
    p_known_revision: cached?.revision ?? null,
  });
  const revision = Number(snapshot.revision);
  let tables: Tables;
  if (snapshot.tables) {
    tables = fromDbTables(snapshot.tables);
    setCache({ revision, tables: structuredClone(tables) });
  } else if (cached && cached.revision === revision) {
    tables = structuredClone(cached.tables);
  } else {
    // The cache was dropped while the call was in flight; read everything.
    setCache(null);
    return openSession();
  }
  const store: DemoStore = {
    ...tables,
    seeded_at: new Date(snapshot.seeded_at).toISOString(),
    shape: STORE_SHAPE,
    version: Number(snapshot.version),
    counters: {},
    idBase: ID_BLOCK * (Number(snapshot.id_block) + 1),
  };
  return new DatabaseSession(store, revision);
}

export async function resetDatabase(
  data: DemoData,
): Promise<{ seeded_at: string; version: number }> {
  const result = await rpc<{
    version: number;
    seeded_at: string;
    revision: number;
  }>("burhan_reset", {
    p_tables: toDbTables(data),
    p_seeded_at: data.seeded_at,
  });
  setCache(null);
  return {
    seeded_at: new Date(result.seeded_at).toISOString(),
    version: Number(result.version),
  };
}

export async function readDatabaseChanges(): Promise<{
  version: number;
  seeded_at: string;
}> {
  const result = await rpc<{ version: number; seeded_at: string }>(
    "burhan_changes",
    {},
  );
  return {
    version: Number(result.version),
    seeded_at: new Date(result.seeded_at).toISOString(),
  };
}
