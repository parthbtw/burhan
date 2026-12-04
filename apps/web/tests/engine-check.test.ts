import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  analyzeMessageResponseSchema,
  analyzeUrlResponseSchema,
  type CheckResult,
} from "@/lib/contracts";
import mockMessage from "@/lib/contracts/mocks/engine/analyze-message.hero.json";
import mockUrl from "@/lib/contracts/mocks/engine/analyze-url.hero.json";
import { analyzeText, DEMO_MODEL_VERSIONS } from "@/lib/demo/analyzer";
import {
  buildAnalyzerRegistry,
  ENGINE_CHECK_TIMEOUT_MS,
  mergeEngineAnalysis,
  runCheck,
} from "@/lib/demo/check";
import {
  GENUINE_SEALED_SMS,
  HERO_SMS_AR,
  HERO_SMS_EN,
} from "@/lib/demo/fixtures/scenario";
import { resetDemo } from "@/lib/demo/store";
import { DEMO_NOW } from "./helpers";

const ENGINE_MESSAGE = analyzeMessageResponseSchema.parse({
  ...mockMessage,
  score: 0.98,
  model_version: "msg-xlmr-large-2026-11-10",
});
const ENGINE_URL = analyzeUrlResponseSchema.parse({
  ...mockUrl,
  score: 0.93,
  model_version: "url-lgbm-2026-11-10",
});

const HERO_HIGHLIGHTS = [
  ["seal_missing", 0, 21],
  ["reward_lure", 42, 63],
  ["urgency", 74, 89],
  ["threat_penalty", 93, 113],
  ["lookalike_domain", 123, 142],
];

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

// An engine stand-in that answers by path, the way the FastAPI routes do.
function answeringEngine(
  messageBody: unknown = ENGINE_MESSAGE,
  urlBody: unknown = ENGINE_URL,
) {
  return vi.fn(async (...args: [RequestInfo | URL, RequestInit?]) => {
    const url = String(args[0]);
    if (url.endsWith("/v1/analyze/message")) return jsonResponse(messageBody);
    if (url.endsWith("/v1/analyze/url")) return jsonResponse(urlBody);
    return jsonResponse({ detail: "not found" }, 404);
  });
}

const check = (text: string) =>
  runCheck({ text }, { now: DEMO_NOW, useLocalAnalyzer: false });

function highlightSpans(result: CheckResult) {
  return result.highlights.map((item) => [item.category, item.start, item.end]);
}

beforeEach(() => {
  resetDemo(DEMO_NOW);
  vi.stubEnv("ENGINE_MOCK", "false");
  vi.stubEnv("ENGINE_URL", "http://engine.test");
  vi.stubEnv("ENGINE_API_KEY", "test-key");
  // Keep the explanation step on its templates so no test reaches OpenAI.
  vi.stubEnv("OPENAI_API_KEY", "");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("check through the Burhan Engine", () => {
  it("uses the engine scores and model versions, and keeps the five hero highlights", async () => {
    const fetchMock = answeringEngine();
    vi.stubGlobal("fetch", fetchMock);
    const result = await check(HERO_SMS_EN);
    expect(result.verdict).toBe("confirmed_fake");
    expect(result.case_ref).toBe("BRH-2026-0107");
    expect(highlightSpans(result)).toEqual(HERO_HIGHLIGHTS);
    expect(result.model_versions).toEqual({
      url: "url-lgbm-2026-11-10",
      message: "msg-xlmr-large-2026-11-10",
    });
    const paths = fetchMock.mock.calls.map((call) => String(call[0])).sort();
    expect(paths).toEqual([
      "http://engine.test/v1/analyze/message",
      "http://engine.test/v1/analyze/url",
    ]);
    const init = fetchMock.mock.calls[0][1] as RequestInit;
    expect((init.headers as Record<string, string>)["x-engine-key"]).toBe(
      "test-key",
    );
  });

  it("signs engine calls with a bearer token only when one is configured", async () => {
    const plain = answeringEngine();
    vi.stubGlobal("fetch", plain);
    await check(HERO_SMS_EN);
    const plainHeaders = (plain.mock.calls[0][1] as RequestInit)
      .headers as Record<string, string>;
    expect(plainHeaders.authorization).toBeUndefined();

    vi.stubEnv("ENGINE_BEARER_TOKEN", "hf_test_token");
    const signed = answeringEngine();
    vi.stubGlobal("fetch", signed);
    await check(HERO_SMS_EN);
    const signedHeaders = (signed.mock.calls[0][1] as RequestInit)
      .headers as Record<string, string>;
    expect(signedHeaders.authorization).toBe("Bearer hf_test_token");
    expect(signedHeaders["x-engine-key"]).toBe("test-key");
  });

  it("never turns a high model score into Confirmed fake without a human-confirmed indicator", async () => {
    vi.stubGlobal("fetch", answeringEngine());
    const result = await check(
      "Fujairah Finance: your refund is waiting, pay now at https://fujairah-claims.xyz/pay",
    );
    expect(result.verdict).toBe("suspicious");
    expect(result.model_versions.message).toBe("msg-xlmr-large-2026-11-10");
  });

  it("keeps the genuine sealed SMS Verified official", async () => {
    vi.stubGlobal("fetch", answeringEngine());
    const result = await check(GENUINE_SEALED_SMS);
    expect(result.verdict).toBe("verified_official");
    expect(result.seal?.result).toBe("valid_match");
  });

  it("falls back to the stand-in when the engine is down", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("fetch failed");
      }),
    );
    for (const text of [HERO_SMS_EN, HERO_SMS_AR]) {
      const result = await check(text);
      expect(result.verdict).toBe("confirmed_fake");
      expect(result.highlights).toHaveLength(5);
      expect(result.model_versions).toEqual(DEMO_MODEL_VERSIONS);
    }
  });

  it("falls back when the engine answers outside the contract or with an error status", async () => {
    vi.stubGlobal("fetch", answeringEngine({ nonsense: true }));
    const broken = await check(HERO_SMS_EN);
    expect(broken.model_versions).toEqual(DEMO_MODEL_VERSIONS);
    expect(highlightSpans(broken)).toEqual(HERO_HIGHLIGHTS);

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ detail: "Invalid engine key." }, 401)),
    );
    const refused = await check(HERO_SMS_EN);
    expect(refused.model_versions).toEqual(DEMO_MODEL_VERSIONS);
  });

  it(
    "falls back when the engine is too slow",
    async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn(
          (_input: RequestInfo | URL, init?: RequestInit) =>
            new Promise<Response>((_resolve, reject) => {
              init?.signal?.addEventListener("abort", () =>
                reject(init.signal?.reason),
              );
            }),
        ),
      );
      const started = Date.now();
      const result = await check(HERO_SMS_EN);
      const elapsed = Date.now() - started;
      expect(result.verdict).toBe("confirmed_fake");
      expect(result.model_versions).toEqual(DEMO_MODEL_VERSIONS);
      expect(elapsed).toBeGreaterThanOrEqual(ENGINE_CHECK_TIMEOUT_MS - 100);
      expect(elapsed).toBeLessThan(ENGINE_CHECK_TIMEOUT_MS + 2_000);
    },
    ENGINE_CHECK_TIMEOUT_MS + 5_000,
  );
});

describe("mergeEngineAnalysis", () => {
  it("takes phrase flags and scores from the engine and keeps local link and Seal flags", () => {
    const { analysis } = analyzeText(HERO_SMS_EN, buildAnalyzerRegistry());
    const engineMessage = {
      ...ENGINE_MESSAGE,
      // The engine sees only the urgency phrase, and claims a link flag the web side ignores.
      red_flags: ENGINE_MESSAGE.red_flags.filter(
        (flag) =>
          flag.category === "urgency" || flag.category === "lookalike_domain",
      ),
    };
    const merged = mergeEngineAnalysis(
      analysis,
      { message: engineMessage, url: ENGINE_URL },
      false,
    );
    expect(merged.red_flags.map((flag) => flag.category)).toEqual([
      "seal_missing",
      "urgency",
      "lookalike_domain",
    ]);
    expect(merged.s_msg).toBe(0.98);
    expect(merged.s_url).toBe(0.93);
  });

  it("drops the message score and version for a bare link", () => {
    const { analysis, extraction } = analyzeText(
      "https://fujairah-refund.com/claim",
      buildAnalyzerRegistry(),
    );
    expect(extraction.bare).toBe(true);
    const merged = mergeEngineAnalysis(
      analysis,
      { message: ENGINE_MESSAGE, url: ENGINE_URL },
      true,
    );
    expect(merged.s_msg).toBe(0);
    expect(merged.model_versions).toEqual({
      url: "url-lgbm-2026-11-10",
      message: null,
    });
  });

  it("keeps the local link score when there is no risky link", () => {
    const { analysis } = analyzeText(
      "Your appointment is confirmed for Monday.",
      buildAnalyzerRegistry(),
    );
    const merged = mergeEngineAnalysis(
      analysis,
      { message: ENGINE_MESSAGE, url: null },
      false,
    );
    expect(merged.s_url).toBe(0);
    expect(merged.model_versions.url).toBeNull();
  });
});

describe("engine offsets", () => {
  it("converts code point offsets to UTF-16 after an emoji", async () => {
    const { codePointToUtf16 } = await import("@/lib/demo/check");
    const text = "\u{1F6A8} Claim it within 24 hours";
    const cpStart = Array.from(text).indexOf("w");
    const start = codePointToUtf16(text, cpStart);
    expect(text.slice(start, start + 6)).toBe("within");
    expect(codePointToUtf16("plain text", 5)).toBe(5);
  });
});
