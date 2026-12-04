import { readdirSync } from "node:fs";
import { ok } from "@/lib/api";
import { healthResponseSchema, type EngineHealth } from "@/lib/contracts";
import { demoConfig } from "@/lib/demo/config";
import { repository } from "@/lib/demo/data";
import { HERO_CASE_ID } from "@/lib/demo/fixtures/scenario";
import { errorResponse } from "@/lib/demo/http";
import { listReplays } from "@/lib/demo/investigation";
import { getStore } from "@/lib/demo/store";
import { reportCount } from "@/lib/demo/views";
import { engine } from "@/lib/engine";
import { env } from "@/lib/env";
import { llmSettings } from "@/lib/llm";

export const dynamic = "force-dynamic";

const HERO_TARGET = "fujairah-refund.com";

// Number of cached LLM answers on disk. Reads only the folder listing, never a key.
function llmCacheEntries(): number {
  const dir = llmSettings.cacheDir;
  if (!dir) return 0;
  try {
    return readdirSync(dir).filter((name) => name.endsWith(".json")).length;
  } catch {
    return 0;
  }
}

// Web liveness, the engine's view (with its model versions), the state of the active demo
// data backend, the replay fixtures, and whether answers come from OpenAI or templates.
// It never returns a secret: only "configured" or "template" for the OpenAI key.
export async function GET() {
  let engineStatus: "ok" | "mock" | "unavailable";
  let engineInfo: EngineHealth | null = null;
  try {
    const health = await engine.health();
    engineStatus = engine.isMock() ? "mock" : "ok";
    if (!engine.isMock()) engineInfo = health;
  } catch {
    engineStatus = "unavailable";
  }
  const replays = listReplays();
  const backend = repository();
  try {
    return await backend.run(async () => {
      const store = getStore();
      const hero = store.cases.find((row) => row.id === HERO_CASE_ID);
      return ok(
        healthResponseSchema.parse({
          web: "ok",
          engine: engineStatus,
          demo_mode: env.demoMode,
          store: {
            status: "ok",
            kind: backend.kind === "supabase" ? "supabase" : "in_memory_demo",
            version: store.version,
            seeded_at: store.seeded_at,
            cases: store.cases.length,
            signals: store.signals.length,
            hero_case_reports: hero ? reportCount(hero) : null,
          },
          llm: demoConfig.llmConfigured ? "configured" : "template",
          engine_info: engineInfo
            ? {
                version: engineInfo.version,
                models: engineInfo.models,
                replay_mode: engineInfo.replay_mode,
                live_lookups: engineInfo.live_lookups,
              }
            : null,
          replay: {
            fixtures: replays.length,
            hero_ready: replays.some((replay) => replay.targets.includes(HERO_TARGET)),
          },
          llm_cache_entries: llmCacheEntries(),
        }),
      );
    });
  } catch (error) {
    return errorResponse(error, "health");
  }
}
