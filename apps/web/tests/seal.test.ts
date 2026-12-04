import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { DemoError } from "@/lib/demo/errors";
import {
  COPY_ATTACK_SMS,
  EXPIRED_SEAL_CODE,
  GENUINE_SEAL_CODE,
  GENUINE_SEALED_SMS,
  GENUINE_SEALED_TEXT,
  HERO_SMS_EN,
  OFFICIAL_SENDER_ID,
  UNKNOWN_SEAL_CODE,
} from "@/lib/demo/fixtures/scenario";
import { getStore, resetDemo } from "@/lib/demo/store";
import {
  canonicalSealText,
  normalizeRecipient,
  recipientHash,
  sealMessageHash,
} from "@/lib/seal/canonical";
import {
  detectSealCode,
  formatSealCode,
  formatSealCodeInput,
  generateSealCode,
  normalizeSealCode,
  SEAL_ALPHABET,
  sealLine,
} from "@/lib/seal/code";
import {
  enforceSealRateLimit,
  issueSeal,
  SEAL_ALERT_THRESHOLD,
  SEAL_VERIFY_LIMIT_PER_MINUTE,
  verifySealCode,
} from "@/lib/seal/service";
import { evaluateSeal, sealVerdict, type SealFacts } from "@/lib/seal/verify";
import { DEMO_NOW } from "./helpers";

describe("seal codes", () => {
  it("uses the Crockford alphabet without I, L, O and U", () => {
    expect(SEAL_ALPHABET).toHaveLength(32);
    for (const letter of "ILOU") expect(SEAL_ALPHABET).not.toContain(letter);
  });

  it("generates 8 characters from the alphabet, different each time", () => {
    const codes = new Set<string>();
    for (let i = 0; i < 500; i++) {
      const code = generateSealCode();
      expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{8}$/);
      codes.add(code);
    }
    // 40 random bits: 500 draws colliding would mean the randomness is broken.
    expect(codes.size).toBe(500);
  });

  it("formats as XXXX-XXXX", () => {
    expect(formatSealCode("7K4Q2M9X")).toBe("7K4Q-2M9X");
    expect(formatSealCode("7k4q-2m9x")).toBe("7K4Q-2M9X");
    expect(formatSealCodeInput("7k4q2")).toBe("7K4Q-2");
    expect(formatSealCodeInput("7k4q 2m9x extra")).toBe("7K4Q-2M9X");
  });

  it("normalizes typed codes and rejects impossible ones", () => {
    expect(normalizeSealCode("7k4q-2m9x")).toBe("7K4Q2M9X");
    expect(normalizeSealCode(" 7K4Q 2M9X ")).toBe("7K4Q2M9X");
    // Crockford reading: O is 0, I and L are 1.
    expect(normalizeSealCode("OIL0-0000")).toBe("01100000");
    expect(normalizeSealCode("7K4Q-2M9")).toBeNull();
    expect(normalizeSealCode("UUUU-UUUU")).toBeNull();
  });

  it("detects the code line in English and Arabic, with or without the hyphen", () => {
    const english = detectSealCode(GENUINE_SEALED_SMS);
    expect(english).toMatchObject({
      code: "7K4Q2M9X",
      label: "en",
      wellFormed: true,
    });
    expect(GENUINE_SEALED_SMS.slice(english?.start, english?.end)).toBe(
      "Burhan code: 7K4Q-2M9X",
    );
    expect(detectSealCode("رسالة رسمية. رمز برهان: 7K4Q-2M9X")).toMatchObject({
      code: "7K4Q2M9X",
      label: "ar",
    });
    expect(detectSealCode("BURHAN CODE 7k4q2m9x")?.code).toBe("7K4Q2M9X");
    expect(detectSealCode(HERO_SMS_EN)).toBeNull();
    expect(sealLine("7K4Q2M9X", "en")).toBe("Burhan code: 7K4Q-2M9X");
    expect(sealLine("7K4Q2M9X", "ar")).toBe("رمز برهان: 7K4Q-2M9X");
  });
});

describe("canonical text and hashing", () => {
  it("removes the seal line, collapses whitespace, lowercases, and uses ASCII digits", () => {
    expect(
      canonicalSealText(
        "  Your  FEE of AED ١٢٠٠\nis due.\nBurhan code: 7K4Q-2M9X ",
      ),
    ).toBe("your fee of aed 1200 is due.");
  });

  it("gives the same hash for copies that differ only in spacing, case, digits, or seal line", () => {
    const hash = sealMessageHash(GENUINE_SEALED_TEXT);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(sealMessageHash(GENUINE_SEALED_SMS)).toBe(hash);
    expect(
      sealMessageHash(`${GENUINE_SEALED_TEXT}\nرمز برهان: 7K4Q-2M9X`),
    ).toBe(hash);
    expect(
      sealMessageHash(GENUINE_SEALED_TEXT.toUpperCase().replace(/ /g, "  ")),
    ).toBe(hash);
    expect(sealMessageHash(GENUINE_SEALED_TEXT.replace("1,200", "١,٢٠٠"))).toBe(
      hash,
    );
  });

  it("gives a different hash when one word changes", () => {
    expect(
      sealMessageHash(
        GENUINE_SEALED_TEXT.replace("fujairah.ae", "fujairah-refund.com"),
      ),
    ).not.toBe(sealMessageHash(GENUINE_SEALED_TEXT));
  });

  it("hashes recipients with a keyed HMAC over the E.164 number", () => {
    expect(normalizeRecipient("050 555 0199")).toBe("+971505550199");
    expect(normalizeRecipient("00971505550199")).toBe("+971505550199");
    expect(normalizeRecipient("not a number")).toBeNull();
    const one = recipientHash("+971505550199", "pepper-a");
    expect(one).toMatch(/^[0-9a-f]{64}$/);
    expect(recipientHash("+971505550199", "pepper-a")).toBe(one);
    expect(recipientHash("+971505550199", "pepper-b")).not.toBe(one);
    expect(recipientHash("+971505550198", "pepper-a")).not.toBe(one);
  });
});

describe("the verification table (pure)", () => {
  const seal: SealFacts = {
    sender_id: "FujFinance",
    message_hash: "hash-of-message",
    recipient_hash: null,
    expires_at: "2026-12-10T00:00:00.000Z",
    status: "active",
  };
  const match = {
    textHash: "hash-of-message",
    sender: null,
    recipientHash: null,
  };

  it.each([
    ["valid_match", seal, match],
    ["valid_match", seal, { ...match, sender: "fujfinance" }],
    ["valid_code_only", seal, { ...match, textHash: null }],
    ["text_mismatch", seal, { ...match, textHash: "other" }],
    ["sender_mismatch", seal, { ...match, sender: "FUJ-FINANCE" }],
    ["expired", { ...seal, expires_at: "2026-11-02T00:00:00.000Z" }, match],
    ["revoked", { ...seal, status: "revoked" as const }, match],
    ["unknown", null, match],
    [
      "text_mismatch",
      { ...seal, recipient_hash: "a" },
      { ...match, recipientHash: "b" },
    ],
    [
      "valid_match",
      { ...seal, recipient_hash: "a" },
      { ...match, recipientHash: "a" },
    ],
  ] as const)("returns %s", (expected, facts, input) => {
    expect(evaluateSeal(facts, input, DEMO_NOW)).toBe(expected);
  });

  it("maps results to verdicts: only a full match is Verified Official", () => {
    expect(sealVerdict("valid_match")).toBe("verified_official");
    expect(sealVerdict("valid_code_only")).toBe("not_verified");
    for (const result of [
      "text_mismatch",
      "sender_mismatch",
      "expired",
      "revoked",
      "unknown",
      "no_seal_gov_claim",
    ] as const) {
      expect(sealVerdict(result)).toBe("suspicious");
    }
  });
});

describe("verification against the demo store", () => {
  beforeEach(() => {
    resetDemo(DEMO_NOW);
  });

  it("verifies the genuine sealed SMS", () => {
    const result = verifySealCode(
      {
        code: GENUINE_SEAL_CODE,
        text: GENUINE_SEALED_SMS,
        sender: OFFICIAL_SENDER_ID,
      },
      DEMO_NOW,
    );
    expect(result.result).toBe("valid_match");
    expect(result.verdict).toBe("verified_official");
    expect(result.message.en).toBe("Verified by Fujairah Finance Department");
    expect(result.entity?.slug).toBe("fujairah-finance");
    expect(result.original_text).toBe(GENUINE_SEALED_TEXT);
  });

  it("returns every other state of the table", () => {
    const check = (input: Parameters<typeof verifySealCode>[0]) =>
      verifySealCode(input, DEMO_NOW);
    expect(check({ code: GENUINE_SEAL_CODE }).result).toBe("valid_code_only");
    const copy = check({ code: GENUINE_SEAL_CODE, text: COPY_ATTACK_SMS });
    expect(copy.result).toBe("text_mismatch");
    expect(copy.verdict).toBe("suspicious");
    expect(copy.message.en).toBe("Seal does not match. This is likely a scam.");
    expect(
      check({
        code: GENUINE_SEAL_CODE,
        text: GENUINE_SEALED_SMS,
        sender: "FUJ-FINANCE",
      }).result,
    ).toBe("sender_mismatch");
    const expired = check({ code: EXPIRED_SEAL_CODE });
    expect(expired.result).toBe("expired");
    expect(expired.message.en).toBe("This code has expired.");
    expect(check({ code: UNKNOWN_SEAL_CODE }).result).toBe("unknown");
    expect(check({ code: "UUUU-UUUU" }).result).toBe("unknown");

    const store = getStore();
    const genuine = store.seals.find((row) => row.code === "7K4Q2M9X");
    if (!genuine) throw new Error("seed is missing the genuine seal");
    genuine.status = "revoked";
    expect(
      check({ code: GENUINE_SEAL_CODE, text: GENUINE_SEALED_SMS }).result,
    ).toBe("revoked");
  });

  it("logs hashes only, never the message text", () => {
    const before = getStore().sealVerifications.length;
    verifySealCode(
      { code: GENUINE_SEAL_CODE, text: COPY_ATTACK_SMS, sender: "FUJ-FINANCE" },
      DEMO_NOW,
    );
    const rows = getStore().sealVerifications;
    expect(rows).toHaveLength(before + 1);
    const row = rows[rows.length - 1];
    expect(row).toMatchObject({
      code_input: "7K4Q2M9X",
      result: "text_mismatch",
      sender_input: "FUJ-FINANCE",
    });
    expect(row.text_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(rows)).not.toContain("fee refund");
  });

  it("creates one seal_alert signal after repeated unknown or mismatched attempts", () => {
    const alerts = () =>
      getStore().signals.filter((row) => row.source === "seal_alert");
    for (let i = 0; i < SEAL_ALERT_THRESHOLD - 1; i++) {
      verifySealCode({ code: "8AAA-0000" }, DEMO_NOW);
    }
    expect(alerts()).toHaveLength(0);
    verifySealCode({ code: "8AAA-0000" }, DEMO_NOW);
    expect(alerts()).toHaveLength(1);
    expect(alerts()[0].content_redacted).toContain("8AAA-0000");
    verifySealCode({ code: "8AAA-0000" }, DEMO_NOW);
    expect(alerts()).toHaveLength(1);

    for (let i = 0; i < SEAL_ALERT_THRESHOLD; i++) {
      verifySealCode(
        { code: GENUINE_SEAL_CODE, text: COPY_ATTACK_SMS },
        DEMO_NOW,
      );
    }
    expect(alerts()).toHaveLength(2);
    // Valid checks never raise an alert.
    for (let i = 0; i < 5; i++) {
      verifySealCode(
        { code: GENUINE_SEAL_CODE, text: GENUINE_SEALED_SMS },
        DEMO_NOW,
      );
    }
    expect(alerts()).toHaveLength(2);
  });

  it("limits verification to 10 per minute per IP address", () => {
    for (let i = 0; i < SEAL_VERIFY_LIMIT_PER_MINUTE; i++) {
      enforceSealRateLimit("192.0.2.10", DEMO_NOW);
    }
    let caught: unknown;
    try {
      enforceSealRateLimit("192.0.2.10", DEMO_NOW);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(DemoError);
    expect((caught as DemoError).code).toBe("RATE_LIMITED");
    // Another address is not affected, and the window reopens after a minute.
    expect(() => enforceSealRateLimit("192.0.2.11", DEMO_NOW)).not.toThrow();
    expect(() =>
      enforceSealRateLimit("192.0.2.10", new Date(DEMO_NOW.getTime() + 60_000)),
    ).not.toThrow();
  });

  it("issues a seal that verifies, and binds a recipient without storing the number", () => {
    vi.stubEnv("SEAL_RECIPIENT_PEPPER", "test-pepper-not-a-secret");
    const text =
      "Fujairah Finance Department: Your receipt is ready. View it only through fujairah.ae.";
    const record = issueSeal(
      {
        entity_slug: "fujairah-finance",
        sender_id: "FujFinance",
        text,
        recipient: "050 555 0199",
      },
      "Aisha",
      DEMO_NOW,
    );
    expect(record.code).toMatch(
      /^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/,
    );
    expect(record.sealed_text).toBe(`${text}\nBurhan code: ${record.code}`);
    expect(new Date(record.expires_at).getTime() - DEMO_NOW.getTime()).toBe(
      30 * 24 * 3600 * 1000,
    );

    const sealed = record.sealed_text as string;
    expect(
      verifySealCode(
        { code: record.code, text: sealed, recipient: "+971 50 555 0199" },
        DEMO_NOW,
      ).result,
    ).toBe("valid_match");
    expect(
      verifySealCode(
        { code: record.code, text: sealed, recipient: "+971 50 555 0198" },
        DEMO_NOW,
      ).result,
    ).toBe("text_mismatch");
    expect(
      verifySealCode({ code: record.code, text: sealed }, DEMO_NOW).result,
    ).toBe("valid_match");

    const stored = getStore().seals.find((row) => row.id === record.id);
    expect(stored?.recipient_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(getStore())).not.toContain("505550199");
    vi.unstubAllEnvs();
  });

  it("refuses to issue for an entity that has not adopted the Seal", () => {
    expect(() =>
      issueSeal(
        { entity_slug: "tdra", sender_id: "X", text: "Hello" },
        "Aisha",
        DEMO_NOW,
      ),
    ).toThrow(/has not adopted/);
  });
});
