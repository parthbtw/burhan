"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { subscribeToChanges } from "@/lib/supabase/browser";

// Browser-side helpers for the Burhan API envelope.
export class ApiError extends Error {
  constructor(
    public code: string,
    message: string,
    public status: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function unwrap<T>(response: Response): Promise<T> {
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    // fall through to the generic error below
  }
  const envelope = body as { data?: T; error?: { code: string; message: string } } | null;
  if (response.ok && envelope && "data" in envelope) return envelope.data as T;
  throw new ApiError(
    envelope?.error?.code ?? "INTERNAL",
    envelope?.error?.message ?? "Something went wrong. Please try again.",
    response.status,
  );
}

export async function apiGet<T>(path: string, signal?: AbortSignal): Promise<T> {
  return unwrap<T>(await fetch(path, { cache: "no-store", signal }));
}

export async function apiSend<T>(path: string, body?: unknown, method: "POST" | "PATCH" = "POST"): Promise<T> {
  return unwrap<T>(
    await fetch(path, {
      method,
      headers: { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
}

export type LiveState<T> = {
  data: T | null;
  error: ApiError | null;
  loading: boolean;
  refresh: () => void;
};

// Fetches a resource and refetches when the demo data changes. With the public Supabase settings
// present it refetches as soon as a realtime ping on app_changes arrives (decision D-19). The
// cheap /api/changes counter is still polled every 2 seconds as the fallback (no keys, the memory
// backend, or a dropped realtime connection).
export function useLive<T>(path: string | null, intervalMs = 2000): LiveState<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(path !== null);
  const version = useRef<number | null>(null);

  const load = useCallback(async () => {
    if (path === null) return;
    try {
      setData(await apiGet<T>(path));
      setError(null);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught : new ApiError("INTERNAL", "Something went wrong.", 500));
    } finally {
      setLoading(false);
    }
  }, [path]);

  useEffect(() => {
    if (path === null) return;
    let stopped = false;
    // The first fetch runs from a timer callback so state is only ever set from callbacks.
    const first = setTimeout(() => void load(), 0);
    const timer = setInterval(async () => {
      try {
        const changes = await apiGet<{ version: number }>("/api/changes");
        if (stopped) return;
        if (version.current !== null && changes.version !== version.current) void load();
        version.current = changes.version;
      } catch {
        // A missed poll is harmless; the next one catches up.
      }
    }, intervalMs);
    const unsubscribe = subscribeToChanges((next) => {
      if (stopped) return;
      // Remember the version, so the next poll does not fetch the same change again.
      if (next !== null) version.current = next;
      void load();
    });
    return () => {
      stopped = true;
      clearTimeout(first);
      clearInterval(timer);
      unsubscribe();
    };
  }, [path, intervalMs, load]);

  return { data, error, loading, refresh: () => void load() };
}
