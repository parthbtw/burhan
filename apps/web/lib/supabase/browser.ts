"use client";
// Realtime "something changed" pings for the browser (decision D-19).
// One shared Supabase channel listens to the app_changes row with the publishable key.
// The ping carries only a version number; screens then refetch through the scoped API, so
// what a persona can see never depends on realtime payloads.
import {
  createClient,
  type RealtimeChannel,
  type SupabaseClient,
} from "@supabase/supabase-js";

type Listener = (version: number | null) => void;

// Inlined at build time. Both are public values.
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";

export function realtimeConfigured(): boolean {
  return Boolean(SUPABASE_URL && PUBLISHABLE_KEY);
}

const listeners = new Set<Listener>();
let client: SupabaseClient | null = null;
let channel: RealtimeChannel | null = null;
let starting: Promise<void> | null = null;

function versionOf(payload: unknown): number | null {
  const row = (payload as { new?: { version?: unknown } } | null)?.new;
  const value = Number(row?.version);
  return Number.isFinite(value) ? value : null;
}

// A static import on purpose: a lazily loaded chunk made the dev server's Fast Refresh reload
// the page in a loop.
async function start(): Promise<void> {
  client ??= createClient(SUPABASE_URL, PUBLISHABLE_KEY, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
  channel = client
    .channel("burhan-app-changes")
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "app_changes" },
      (payload) => {
        const version = versionOf(payload);
        for (const listener of listeners) listener(version);
      },
    )
    .subscribe();
  // Every screen left while the channel was opening.
  if (listeners.size === 0) {
    const closing = channel;
    channel = null;
    void client.removeChannel(closing);
  }
}

// Calls listener on every change. Returns the unsubscribe function. Does nothing when the
// public Supabase settings are missing (the 2-second poll still runs).
export function subscribeToChanges(listener: Listener): () => void {
  if (!realtimeConfigured()) return () => undefined;
  listeners.add(listener);
  if (!channel && !starting) {
    starting = start()
      .catch(() => {
        // Realtime is an extra; the poll keeps screens current without it.
        channel = null;
      })
      .finally(() => {
        starting = null;
      });
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && channel && client) {
      const closing = channel;
      channel = null;
      void client.removeChannel(closing);
    }
  };
}
