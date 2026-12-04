import { describe, expect, it } from "vitest";
import {
  bandForRisk,
  confidenceForRisk,
  decideVerdict,
  fuseRisk,
  selectReasons,
  type VerdictInput,
} from "@/lib/verdict";

const base: VerdictInput = {
  items: [],
  red_flags: [],
  seal: null,
  gov_claim_without_seal: false,
  confirmed: null,
  s_url: 0,
  s_msg: 0,
  lookalike: "none",
};

const officialLink = {
  kind: "link",
  value: "fujairah.ae",
  registry: "official",
} as const;
const unknownLink = {
  kind: "link",
  value: "fujairah-refund.com",
  registry: "none",
} as const;
const listedSender = {
  kind: "sender",
  value: "FUJFINANCE",
  registry: "listed",
} as const;
const confirmed = {
  indicator: "fujairah-refund.com",
  case_ref: "BRH-2026-0107",
  confirmed_at: "2026-11-10T10:05:00.000Z",
};
const critical = {
  category: "lookalike_domain",
  severity: "critical",
} as const;
const high = { category: "payment_request", severity: "high" } as const;
const medium = { category: "urgency", severity: "medium" } as const;
const sealMismatch = {
  category: "seal_mismatch",
  severity: "critical",
} as const;

describe("risk fusion (rule 5)", () => {
  it("follows the formula exactly", () => {
    const { risk, components } = fuseRisk({
      s_url: 0.65,
      s_msg: 0.7,
      red_flags: [medium, medium, critical],
      lookalike: "combosquat",
    });
    expect(components).toEqual({
      s_url: 0.65,
      s_msg: 0.7,
      s_flags: 0.8,
      s_lookalike: 0.6,
    });
    expect(risk).toBeCloseTo(1 - 0.35 * 0.3 * 0.2 * 0.4, 4);
  });

  it.each([
    ["low", 0.05],
    ["medium", 0.15],
    ["high", 0.3],
    ["critical", 0.5],
  ] as const)("weights a %s flag as %s", (severity, weight) => {
    const { components } = fuseRisk({
      ...base,
      red_flags: [{ category: "urgency", severity }],
    });
    expect(components.s_flags).toBeCloseTo(weight, 10);
  });

  it("caps the flag score at 0.9", () => {
    const { components } = fuseRisk({
      ...base,
      red_flags: [critical, critical, critical],
    });
    expect(components.s_flags).toBe(0.9);
  });

  it.each([
    ["close_match", 0.8],
    ["combosquat", 0.6],
    ["none", 0],
  ] as const)("scores lookalike %s as %s", (lookalike, expected) => {
    expect(fuseRisk({ ...base, lookalike }).components.s_lookalike).toBe(
      expected,
    );
  });

  it("is zero when nothing applies", () => {
    expect(fuseRisk(base).risk).toBe(0);
  });
});

describe("bands and confidence (rules 6 and 7)", () => {
  it.each([
    [0.7, "suspicious_high"],
    [0.95, "suspicious_high"],
    [0.6999, "suspicious"],
    [0.4, "suspicious"],
    [0.3999, "not_verified"],
    [0, "not_verified"],
  ] as const)("risk %s is in band %s", (risk, band) => {
    expect(bandForRisk(risk)).toBe(band);
  });

  it.each([
    [0.5, "low"],
    [0.65, "low"],
    [0.7, "medium"],
    [0.12, "medium"],
    [0.9, "high"],
    [0.03, "high"],
  ] as const)("risk %s gives %s confidence", (risk, confidence) => {
    expect(confidenceForRisk(risk)).toBe(confidence);
  });
});

describe("verdict rules, in order", () => {
  const cases: Array<{
    name: string;
    input: Partial<VerdictInput>;
    verdict: string;
    rule: string;
    confidence?: string;
  }> = [
    {
      name: "rule 1: every link is official and nothing serious is flagged",
      input: { items: [officialLink], red_flags: [medium] },
      verdict: "verified_official",
      rule: "registry_match",
      confidence: "high",
    },
    {
      name: "rule 1 holds with a placeholder sender next to an official link",
      input: { items: [officialLink, listedSender] },
      verdict: "verified_official",
      rule: "registry_match",
    },
    {
      name: "rule 1 fails when one link is not in the Registry",
      input: { items: [officialLink, unknownLink] },
      verdict: "not_verified",
      rule: "risk_score",
    },
    {
      name: "rule 1 fails on a high red flag",
      input: { items: [officialLink], red_flags: [high] },
      verdict: "not_verified",
      rule: "risk_score",
    },
    {
      name: "rule 1 needs at least one verified official match",
      input: { items: [listedSender] },
      verdict: "not_verified",
      rule: "risk_score",
    },
    {
      name: "rule 2: a valid seal whose text matches",
      input: { seal: "valid_match", items: [unknownLink] },
      verdict: "verified_official",
      rule: "seal_valid",
      confidence: "high",
    },
    {
      name: "rule 3: seal text mismatch is Suspicious, never Confirmed Fake",
      input: {
        seal: "text_mismatch",
        items: [unknownLink],
        red_flags: [sealMismatch, critical],
        confirmed,
      },
      verdict: "suspicious",
      rule: "seal_failed",
      confidence: "high",
    },
    {
      name: "rule 3 beats rule 1: official links with a failed seal",
      input: { seal: "sender_mismatch", items: [officialLink] },
      verdict: "suspicious",
      rule: "seal_failed",
    },
    ...(["expired", "revoked", "unknown"] as const).map((seal) => ({
      name: `rule 3: a seal that is ${seal}`,
      input: { seal },
      verdict: "suspicious",
      rule: "seal_failed",
    })),
    {
      name: "rule 4: a human-confirmed indicator",
      input: { confirmed, items: [unknownLink], red_flags: [critical] },
      verdict: "confirmed_fake",
      rule: "confirmed_indicator",
      confidence: "high",
    },
    {
      name: "rule 6: high risk without confirmation stays Suspicious",
      input: {
        items: [unknownLink],
        red_flags: [critical, high],
        s_url: 0.9,
        s_msg: 0.9,
        lookalike: "close_match",
      },
      verdict: "suspicious",
      rule: "risk_score",
    },
    {
      name: "rule 6: middle risk is Suspicious",
      input: { red_flags: [high, medium] },
      verdict: "suspicious",
      rule: "risk_score",
    },
    {
      name: "rule 6: low risk is Not verified",
      input: { red_flags: [medium], s_msg: 0.1 },
      verdict: "not_verified",
      rule: "risk_score",
    },
    {
      name: "section 11.2: a government claim without a seal is Suspicious",
      input: {
        gov_claim_without_seal: true,
        red_flags: [{ category: "seal_missing", severity: "medium" }],
      },
      verdict: "suspicious",
      rule: "no_seal_gov_claim",
      confidence: "high",
    },
    {
      name: "nothing at all is Not verified",
      input: {},
      verdict: "not_verified",
      rule: "risk_score",
    },
  ];

  it.each(cases)("$name", ({ input, verdict, rule, confidence }) => {
    const decision = decideVerdict({ ...base, ...input });
    expect(decision.verdict).toBe(verdict);
    expect(decision.rule).toBe(rule);
    if (confidence) expect(decision.confidence).toBe(confidence);
  });

  it("returns the case reference and confirmation time with Confirmed Fake", () => {
    const decision = decideVerdict({
      ...base,
      confirmed,
      items: [unknownLink],
    });
    expect(decision.confirmed).toEqual(confirmed);
  });

  it("never produces confirmed_fake from scores alone", () => {
    const worst = decideVerdict({
      ...base,
      items: [unknownLink],
      red_flags: [critical, critical, high, high],
      s_url: 1,
      s_msg: 1,
      lookalike: "close_match",
      gov_claim_without_seal: true,
    });
    expect(worst.risk).toBe(1);
    expect(worst.verdict).toBe("suspicious");
    expect(worst.band).toBe("suspicious_high");
  });
});

describe("reasons (rule 8)", () => {
  const fallback = { code: "none", severity: "low" as const };

  it("keeps at most five, most severe first, original order on ties", () => {
    const picked = selectReasons(
      [
        { code: "m1", severity: "medium" as const },
        { code: "c1", severity: "critical" as const },
        { code: "m2", severity: "medium" as const },
        { code: "h1", severity: "high" as const },
        { code: "l1", severity: "low" as const },
        { code: "m3", severity: "medium" as const },
      ],
      fallback,
    );
    expect(picked.map((reason) => reason.code)).toEqual([
      "c1",
      "h1",
      "m1",
      "m2",
      "m3",
    ]);
  });

  it("never returns an empty list", () => {
    expect(selectReasons([], fallback)).toEqual([fallback]);
  });
});
