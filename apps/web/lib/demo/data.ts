import "server-only";
// The demo data repository: one async interface, two implementations.
//
// - memory:   the in-memory store in lib/demo/store.ts (tests, and the no-key Plan B).
// - supabase: Supabase Postgres is the source of truth (lib/supabase/repository.ts).
//
// The rule that picks one lives in lib/supabase/config.ts. Route handlers go through
// handle() in lib/demo/http.ts, which runs every handler inside withDemoData().
import { dataBackend, type DataBackend } from "@/lib/supabase/config";
import {
  openSession,
  readDatabaseChanges,
  resetDatabase,
} from "@/lib/supabase/repository";
import { logger } from "@/lib/logger";
import { runInContext } from "./context";
import { DemoError } from "./errors";
import { clearRateLimits } from "./rate-limit";
import { seed } from "./seed";
import { getStore, resetDemo } from "./store";

export interface ChangesState {
  version: number;
  seeded_at: string;
}

export interface DemoRepository {
  kind: DataBackend;
  // Runs fn with the demo data loaded; whatever fn changes is saved when it ends.
  // Work fn leaves running (a stream) keeps saving its later changes too.
  run<T>(fn: () => Promise<T>): Promise<T>;
  changes(): Promise<ChangesState>;
  reset(now: Date): Promise<ChangesState>;
}

const memoryRepository: DemoRepository = {
  kind: "memory",
  run: (fn) => fn(),
  async changes() {
    const store = getStore();
    return { version: store.version, seeded_at: store.seeded_at };
  },
  async reset(now) {
    const store = resetDemo(now);
    return { version: store.version, seeded_at: store.seeded_at };
  },
};

function unavailable(error: unknown): DemoError {
  logger.error("database unavailable", {
    error: error instanceof Error ? error.message : "unknown",
  });
  return new DemoError(
    "INTERNAL",
    "The database is not reachable right now. Please try again in a moment.",
  );
}

const supabaseRepository: DemoRepository = {
  kind: "supabase",
  async run(fn) {
    let session;
    try {
      session = await openSession();
    } catch (error) {
      throw unavailable(error);
    }
    const active = session;
    return runInContext(active, async () => {
      let result;
      try {
        result = await fn();
      } catch (error) {
        // Keep what changed before the failure, as the memory store does.
        await active.flush().catch(() => undefined);
        throw error;
      }
      try {
        await active.flush();
      } catch (error) {
        throw unavailable(error);
      }
      return result;
    });
  },
  async changes() {
    try {
      return await readDatabaseChanges();
    } catch (error) {
      throw unavailable(error);
    }
  },
  async reset(now) {
    try {
      const state = await resetDatabase(seed(now));
      clearRateLimits();
      return state;
    } catch (error) {
      throw unavailable(error);
    }
  },
};

export function repository(): DemoRepository {
  return dataBackend() === "supabase" ? supabaseRepository : memoryRepository;
}

export function withDemoData<T>(fn: () => Promise<T>): Promise<T> {
  return repository().run(fn);
}

// Restores the seed state on the active backend. Only is_demo rows are touched.
export function resetDemoData(now: Date = new Date()): Promise<ChangesState> {
  return repository().reset(now);
}

export function readChanges(): Promise<ChangesState> {
  return repository().changes();
}
