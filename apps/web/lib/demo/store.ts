import "server-only";
// The demo data the domain modules read and change.
//
// Two backends sit behind getStore() and mutate() (lib/demo/data.ts picks one):
// - Memory: one JavaScript object on globalThis, so it survives hot reload and is shared by
//   every route handler. Nothing is persisted; restarting the server or resetDemo() reseeds.
// - Database (Supabase): each request works on its own copy loaded from the database
//   (lib/demo/context.ts), and the rows it changes are written back when it ends.
import { isDatabaseBackend } from "@/lib/supabase/config";
import { currentContext } from "./context";
import { clearRateLimits } from "./rate-limit";
import { seed } from "./seed";
import type { DemoData } from "./types";

// Raise this when the shape of DemoData changes, so a hot reload reseeds instead of
// reading an old object that lacks the new fields.
export const STORE_SHAPE = 2;

export interface DemoStore extends DemoData {
  shape: number;
  // Goes up by one on every mutation. Screens watch GET /api/changes and refetch on change.
  version: number;
  counters: Record<string, number>;
  // New ids count up from here (lib/supabase/repository.ts gives each request its own block).
  idBase: number;
}

const STORE_KEY = Symbol.for("burhan.demo.store");
type GlobalWithStore = typeof globalThis & { [STORE_KEY]?: DemoStore };

function build(now: Date, version: number): DemoStore {
  return {
    ...seed(now),
    shape: STORE_SHAPE,
    version,
    counters: {},
    idBase: 1000,
  };
}

function memoryStore(): DemoStore {
  const holder = globalThis as GlobalWithStore;
  const existing = holder[STORE_KEY];
  if (!existing || existing.shape !== STORE_SHAPE) {
    holder[STORE_KEY] = build(new Date(), (existing?.version ?? 0) + 1);
  }
  return holder[STORE_KEY] as DemoStore;
}

// Inside a request on the database backend: that request's copy. Otherwise the memory store.
// (Server components that only read seeded personas may run outside a request context; the
// memory store holds the same seed, so they read the same values.)
export function getStore(): DemoStore {
  return currentContext()?.store ?? memoryStore();
}

// Runs a change and bumps the version once.
export function mutate<T>(change: (store: DemoStore) => T): T {
  const context = currentContext();
  if (!context && isDatabaseBackend()) {
    throw new Error(
      "Demo data changed outside a request context. Wrap the caller in withDemoData().",
    );
  }
  const store = context?.store ?? memoryStore();
  const result = change(store);
  store.version += 1;
  context?.changed(true);
  return result;
}

// Records a change made directly on a row (for example an investigation event) without
// making screens refetch. A no-op for the memory store, which is already up to date.
export function persistSoon(): void {
  currentContext()?.changed(false);
}

// Restores the seed state of the memory store. Only demo data exists in it, so nothing else
// is touched. The version keeps counting up, so watching screens notice the reset.
// Route handlers and server actions call resetDemoData() in lib/demo/data.ts, which also
// resets the database when that backend is active.
export function resetDemo(now: Date = new Date()): DemoStore {
  const holder = globalThis as GlobalWithStore;
  const previous = holder[STORE_KEY];
  holder[STORE_KEY] = build(now, (previous?.version ?? 0) + 1);
  clearRateLimits();
  return holder[STORE_KEY] as DemoStore;
}

// Ids for rows created after the seed. They start above idBase (1001 for the memory store)
// so they never clash with seed ids.
export function nextId(prefix: string): string {
  const store = getStore();
  const next = (store.counters[prefix] ?? store.idBase) + 1;
  store.counters[prefix] = next;
  return `${prefix}-${next}`;
}
