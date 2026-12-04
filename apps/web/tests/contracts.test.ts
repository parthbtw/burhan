import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { z } from "zod";
import {
  analyzeMessageResponseSchema,
  analyzeUrlResponseSchema,
  checkRequestSchema,
  checkResultSchema,
  clusterResponseSchema,
  engineHealthSchema,
  explainResponseSchema,
  investigationEventSchema,
  lookalikesCheckResponseSchema,
  lookalikesGenerateResponseSchema,
  partnerRespondRequestSchema,
  scoreResponseSchema,
} from "@/lib/contracts";

const mocksDir = join(__dirname, "..", "lib", "contracts", "mocks");
const load = (path: string): unknown =>
  JSON.parse(readFileSync(join(mocksDir, path), "utf8"));

// The same engine fixtures are validated by pydantic in services/engine/tests/test_contracts.py.
const engineFixtures: Record<string, z.ZodType> = {
  "health.json": engineHealthSchema,
  "analyze-message.hero.json": analyzeMessageResponseSchema,
  "analyze-url.hero.json": analyzeUrlResponseSchema,
  "score.hero.json": scoreResponseSchema,
  "explain.hero.json": explainResponseSchema,
  "cluster.hero.json": clusterResponseSchema,
  "lookalikes-generate.fujairah.json": lookalikesGenerateResponseSchema,
  "lookalikes-check.demo.json": lookalikesCheckResponseSchema,
  "investigate-events.hero.json": investigationEventSchema.array(),
};

describe("engine contract fixtures", () => {
  it("has a schema for every engine fixture", () => {
    expect(readdirSync(join(mocksDir, "engine")).sort()).toEqual(
      Object.keys(engineFixtures).sort(),
    );
  });

  for (const [file, schema] of Object.entries(engineFixtures)) {
    it(`${file} matches its zod schema`, () => {
      const result = schema.safeParse(load(`engine/${file}`));
      expect(result.error?.issues ?? []).toEqual([]);
    });
  }

  it("rejects a score response that claims confirmed_fake or an unknown verdict", () => {
    const base = load("engine/score.hero.json") as object;
    expect(
      scoreResponseSchema.safeParse({ ...base, verdict: "safe" }).success,
    ).toBe(false);
    expect(
      scoreResponseSchema.safeParse({ ...base, verdict: "confirmed_fake" })
        .success,
    ).toBe(false);
  });
});

describe("web contract fixtures", () => {
  for (const file of ["verify-check.hero.json", "verify-check.unknown.json"]) {
    it(`${file} matches the check result schema`, () => {
      const result = checkResultSchema.safeParse(load(`web/${file}`));
      expect(result.error?.issues ?? []).toEqual([]);
    });
  }

  it("hero highlights point at the exact text", () => {
    const hero = checkResultSchema.parse(load("web/verify-check.hero.json"));
    expect(hero.highlights.length).toBeGreaterThan(0);
    for (const h of hero.highlights) {
      expect(hero.text.slice(h.start, h.end)).toBe(h.text);
    }
  });
});

describe("request validation", () => {
  it("rejects empty and oversized check input", () => {
    expect(checkRequestSchema.safeParse({ text: "   " }).success).toBe(false);
    expect(
      checkRequestSchema.safeParse({ text: "a".repeat(5001) }).success,
    ).toBe(false);
    expect(checkRequestSchema.safeParse({ text: "hello" }).success).toBe(true);
  });

  it("requires a reason when a partner cannot act", () => {
    expect(
      partnerRespondRequestSchema.safeParse({ action: "cant_act" }).success,
    ).toBe(false);
    expect(
      partnerRespondRequestSchema.safeParse({
        action: "cant_act",
        note: "Not our customer",
      }).success,
    ).toBe(true);
    expect(
      partnerRespondRequestSchema.safeParse({ action: "received" }).success,
    ).toBe(true);
  });
});
