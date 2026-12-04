"use client";

import { useMemo, useSyncExternalStore } from "react";
import { checkResultSchema, type CheckResult, type InputType } from "@/lib/contracts";

// The server never stores what a person checks. A result lives only in this browser tab
// (sessionStorage), keyed by check_id, and is gone when the tab closes.
const PREFIX = "burhan.verify.";
const CHANGE_EVENT = "burhan-verify-storage";

export const storageKeys = {
  draft: `${PREFIX}draft`,
  reportDraft: `${PREFIX}report-draft`,
  reported: `${PREFIX}reported`,
  result: (checkId: string) => `${PREFIX}result.${checkId}`,
};

export interface CheckDraft {
  text: string;
  input_type?: InputType;
  claimed_sender?: string;
  // Set by the home screen so the check starts as soon as the check screen opens.
  autostart?: boolean;
}

export interface ReportDraft {
  text: string;
}

function read(key: string): string | null {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeStored(key: string, value: unknown): void {
  try {
    window.sessionStorage.setItem(key, JSON.stringify(value));
    window.dispatchEvent(new Event(CHANGE_EVENT));
  } catch {
    // Storage can be full or blocked. The screens fall back to their empty states.
  }
}

export function removeStored(key: string): void {
  try {
    window.sessionStorage.removeItem(key);
    window.dispatchEvent(new Event(CHANGE_EVENT));
  } catch {
    // Nothing to clean up.
  }
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

// undefined while the page is still hydrating, null when nothing is stored.
function useStoredRaw(key: string | null): string | null | undefined {
  return useSyncExternalStore(
    subscribe,
    () => (key === null ? null : read(key)),
    () => undefined,
  );
}

export type Stored<T> = { status: "loading" } | { status: "missing" } | { status: "found"; value: T };

export function useStoredResult(checkId: string | null): Stored<CheckResult> {
  const raw = useStoredRaw(checkId === null ? null : storageKeys.result(checkId));
  return useMemo<Stored<CheckResult>>(() => {
    if (raw === undefined) return { status: "loading" };
    if (raw === null) return { status: "missing" };
    try {
      const parsed = checkResultSchema.safeParse(JSON.parse(raw));
      return parsed.success ? { status: "found", value: parsed.data } : { status: "missing" };
    } catch {
      return { status: "missing" };
    }
  }, [raw]);
}

export function useStoredJson<T>(key: string | null): Stored<T> {
  const raw = useStoredRaw(key);
  return useMemo<Stored<T>>(() => {
    if (raw === undefined) return { status: "loading" };
    if (raw === null) return { status: "missing" };
    try {
      return { status: "found", value: JSON.parse(raw) as T };
    } catch {
      return { status: "missing" };
    }
  }, [raw]);
}

export function saveResult(result: CheckResult): void {
  writeStored(storageKeys.result(result.check_id), result);
}
