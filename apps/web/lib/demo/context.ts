import "server-only";
// The data context of one server request when the database backend is active.
// The request's copy of the demo data lives here, so the domain modules keep reading and
// changing plain objects through getStore() and mutate() (lib/demo/store.ts), and the
// repository (lib/supabase/repository.ts) writes the changed rows back.
import { AsyncLocalStorage } from "node:async_hooks";
import type { DemoStore } from "./store";

export interface DataContext {
  store: DemoStore;
  // Something changed. bump: true when screens should refetch (a mutate() call),
  // false for quiet bookkeeping such as recording investigation events.
  changed(bump: boolean): void;
}

// On globalThis, like the memory store, so every route bundle shares one instance.
const KEY = Symbol.for("burhan.demo.context");
type GlobalWithContext = typeof globalThis & {
  [KEY]?: AsyncLocalStorage<DataContext>;
};

function storage(): AsyncLocalStorage<DataContext> {
  const holder = globalThis as GlobalWithContext;
  holder[KEY] ??= new AsyncLocalStorage<DataContext>();
  return holder[KEY];
}

export function currentContext(): DataContext | null {
  return storage().getStore() ?? null;
}

export function runInContext<T>(context: DataContext, fn: () => T): T {
  return storage().run(context, fn);
}
