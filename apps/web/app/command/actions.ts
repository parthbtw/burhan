"use server";

import { getViewer } from "@/components/command/server";
import { demoConfig } from "@/lib/demo/config";
import { resetDemoData } from "@/lib/demo/data";

export interface ResetResult {
  ok: boolean;
  seededAt: string | null;
}

// Demo controls: restores the seed state on the active backend. Only
// simulated (is_demo) rows are touched. A server action can be called directly, so it
// checks demo mode and the persona itself.
export async function resetDemoAction(): Promise<ResetResult> {
  if (!demoConfig.demoMode) return { ok: false, seededAt: null };
  const viewer = await getViewer();
  if (viewer.role !== "analyst" && viewer.role !== "admin") {
    return { ok: false, seededAt: null };
  }
  try {
    const state = await resetDemoData();
    return { ok: true, seededAt: state.seeded_at };
  } catch {
    return { ok: false, seededAt: null };
  }
}
