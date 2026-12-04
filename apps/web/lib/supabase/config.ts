// Which data backend the server uses, and the public Supabase settings for the browser.
//
// Backend rule: the database (Supabase) is the source of truth when NEXT_PUBLIC_SUPABASE_URL
// and SUPABASE_SECRET_KEY are both set. Otherwise the in-memory demo store runs (tests and the
// no-key Plan B). DATA_BACKEND=memory forces the memory store even when the keys are set
// (for example for an offline rehearsal).
export type DataBackend = "memory" | "supabase";

export function dataBackend(): DataBackend {
  if ((process.env.DATA_BACKEND ?? "").toLowerCase() === "memory")
    return "memory";
  return process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SECRET_KEY
    ? "supabase"
    : "memory";
}

export function isDatabaseBackend(): boolean {
  return dataBackend() === "supabase";
}

// The table the browser may subscribe to (decision D-19).
export const CHANGES_TABLE = "app_changes";
