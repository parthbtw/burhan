import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { GET as healthRoute } from "@/app/api/health/route";
import { healthResponseSchema } from "@/lib/contracts";
import { resetDemo } from "@/lib/demo/store";
import { readEnvelope } from "./helpers";

// GET /api/health feeds the Demo controls panel and pnpm smoke (T0.10, T6.05).

const ENGINE_HEALTH = {
  status: "ok",
  version: "0.1.0",
  models: { url: "url-lgbm-2026-11-10", message: "msg-xlmr-large-2026-11-10" },
  demo_mode: true,
  replay_mode: "always",
  live_lookups: false,
};

beforeEach(() => {
  resetDemo(new Date());
  vi.unstubAllEnvs();
  vi.stubEnv("DATA_BACKEND", "memory");
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("GET /api/health", () => {
  it("reports the mock engine without model versions, the hero replay, and template answers", async () => {
    vi.stubEnv("OPENAI_API_KEY", "");
    const { status, data } = await readEnvelope(await healthRoute());
    expect(status).toBe(200);
    const health = healthResponseSchema.parse(data);
    expect(health.engine).toBe("mock");
    expect(health.engine_info).toBeNull();
    expect(health.replay).toEqual({ fixtures: 1, hero_ready: true });
    expect(health.llm).toBe("template");
    expect(health.llm_cache_entries).toBe(0);
    expect(health.store.hero_case_reports).toBe(40);
  });

  it("passes on the engine's model versions when the real engine answers", async () => {
    vi.stubEnv("ENGINE_MOCK", "false");
    vi.stubEnv("ENGINE_URL", "http://engine.test");
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(ENGINE_HEALTH), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const { data } = await readEnvelope(await healthRoute());
    const health = healthResponseSchema.parse(data);
    expect(health.engine).toBe("ok");
    expect(health.engine_info).toEqual({
      version: "0.1.0",
      models: ENGINE_HEALTH.models,
      replay_mode: "always",
      live_lookups: false,
    });
    expect(fetchMock).toHaveBeenCalledWith("http://engine.test/health", expect.anything());
  });

  it("says unavailable, with no engine info, when the engine does not answer", async () => {
    vi.stubEnv("ENGINE_MOCK", "false");
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("connection refused"))));
    const { data } = await readEnvelope(await healthRoute());
    const health = healthResponseSchema.parse(data);
    expect(health.engine).toBe("unavailable");
    expect(health.engine_info).toBeNull();
  });

  it("never returns the OpenAI key, only that one is configured", async () => {
    vi.stubEnv("OPENAI_API_KEY", "sk-test-health-route-should-not-leak");
    const response = await healthRoute();
    const text = await response.text();
    expect(text).not.toContain("sk-test-health-route-should-not-leak");
    expect(JSON.parse(text).data.llm).toBe("configured");
  });
});
