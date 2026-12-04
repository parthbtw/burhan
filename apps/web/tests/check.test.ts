import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { POST as checkRoute } from "@/app/api/verify/check/route";
import {
  checkResultSchema,
  checkStreamEventSchema,
  CHECK_STEP_IDS,
  type CheckResult,
} from "@/lib/contracts";
import { analyzeText, extract } from "@/lib/demo/analyzer";
import { acceptFindings } from "@/lib/demo/cases";
import { buildAnalyzerRegistry, runCheck } from "@/lib/demo/check";
import {
  COPY_ATTACK_SMS,
  GENUINE_SEALED_SMS,
  HERO_CASE_ID,
  HERO_SMS_AR,
  HERO_SMS_EN,
  SISTER_SCAM_SMS,
} from "@/lib/demo/fixtures/scenario";
import { startInvestigation } from "@/lib/demo/investigation";
import { getStore, resetDemo } from "@/lib/demo/store";
import { analyst, apiRequest, DEMO_NOW, readEnvelope } from "./helpers";

const check = (text: string, extra: { claimed_sender?: string } = {}) =>
  runCheck({ text, ...extra }, { now: DEMO_NOW, useLocalAnalyzer: true });

function expectHighlightsMatchText(result: CheckResult) {
  expect(result.highlights.length).toBeGreaterThan(0);
  for (const highlight of result.highlights) {
    expect(result.text.slice(highlight.start, highlight.end)).toBe(
      highlight.text,
    );
    expect(highlight.end).toBeGreaterThan(highlight.start);
    expect(highlight.explanation.en.length).toBeGreaterThan(0);
    expect(highlight.explanation.ar.length).toBeGreaterThan(0);
  }
}

beforeEach(() => {
  resetDemo(DEMO_NOW);
});

describe("hero SMS", () => {
  it("English: Confirmed fake with the case reference and exact highlight offsets", async () => {
    const result = await check(HERO_SMS_EN);
    expect(checkResultSchema.safeParse(result).success).toBe(true);
    expect(result).toMatchObject({
      verdict: "confirmed_fake",
      confidence: "high",
      case_ref: "BRH-2026-0107",
      report_count: 40,
      input_type: "sms",
      title: { en: "Confirmed fake", ar: "احتيال مؤكد" },
    });
    expect(result.confirmed_at).toBe(
      new Date(DEMO_NOW.getTime() - 25 * 60_000).toISOString(),
    );
    expectHighlightsMatchText(result);
    // The five warning signs of DEMO_FACTS, in the order they appear in the text.
    expect(
      result.highlights.map((item) => [
        item.category,
        item.severity,
        item.start,
        item.end,
        item.text,
      ]),
    ).toEqual([
      ["seal_missing", "medium", 0, 21, "Fujairah Finance Dept"],
      ["reward_lure", "medium", 42, 63, "fee refund of AED 350"],
      ["urgency", "medium", 74, 89, "within 24 hours"],
      ["threat_penalty", "medium", 93, 113, "it will be cancelled"],
      ["lookalike_domain", "critical", 123, 142, "fujairah-refund.com"],
    ]);
    expect(result.reasons[0].code).toBe("confirmed_indicator");
    expect(result.reasons[0].en).toContain("BRH-2026-0107");
    expect(result.reasons.length).toBeLessThanOrEqual(5);
    expect(result.official_alternative).toMatchObject({
      entity_slug: "fujairah-finance",
      value: "https://fujairah.ae",
      is_placeholder: false,
    });
    expect(result.indicators).toEqual([
      {
        type: "domain",
        value: "fujairah-refund.com",
        status: "confirmed_fake",
      },
    ]);
  });

  it("Arabic: Confirmed fake with highlights that point at the original Arabic text", async () => {
    const result = await check(HERO_SMS_AR);
    expect(result).toMatchObject({
      verdict: "confirmed_fake",
      case_ref: "BRH-2026-0107",
    });
    expectHighlightsMatchText(result);
    expect(result.highlights.map((item) => [item.category, item.text])).toEqual(
      [
        ["seal_missing", "دائرة المالية بالفجيرة"],
        // The tanween at the end stays inside the highlight.
        ["reward_lure", "استرداد رسوم معلق بقيمة 350 درهماً"],
        ["urgency", "خلال 24 ساعة"],
        ["threat_penalty", "سيتم إلغاؤه"],
        ["lookalike_domain", "fujairah-refund.com"],
      ],
    );
    expect(result.reasons.every((reason) => reason.ar.length > 0)).toBe(true);
  });

  it("stays Confirmed fake for citizens after the site is taken down", async () => {
    const row = getStore().indicators.find(
      (item) => item.id === "domain:fujairah-refund.com",
    );
    if (!row) throw new Error("missing hero domain");
    row.status = "neutralized";
    row.neutralized_at = DEMO_NOW.toISOString();
    const result = await check(HERO_SMS_EN);
    expect(result.verdict).toBe("confirmed_fake");
    expect(result.indicators[0].status).toBe("confirmed_fake");
  });
});

describe("other required outcomes", () => {
  it("a sister-site scam is Suspicious until an analyst adds the sister domains to the case", async () => {
    const before = await check(SISTER_SCAM_SMS);
    expect(before).toMatchObject({
      verdict: "suspicious",
      risk_band: "suspicious_high",
      case_ref: null,
    });
    expectHighlightsMatchText(before);
    expect(
      before.highlights.find((item) => item.category === "lookalike_domain")
        ?.text,
    ).toBe("fujairahpay.com");

    // The investigation alone changes nothing: it only suggests.
    const run = startInvestigation(
      { target: "fujairah-refund.com", case_id: HERO_CASE_ID, replay_speed: 0 },
      analyst,
      DEMO_NOW,
    );
    await run.finished;
    expect((await check(SISTER_SCAM_SMS)).verdict).toBe("suspicious");

    acceptFindings(HERO_CASE_ID, undefined, analyst, DEMO_NOW);
    const after = await check(SISTER_SCAM_SMS);
    expect(after).toMatchObject({
      verdict: "confirmed_fake",
      case_ref: "BRH-2026-0107",
    });
  });

  it("the genuine sealed SMS is Verified official, with the seal block", async () => {
    const result = await check(GENUINE_SEALED_SMS);
    expect(result.verdict).toBe("verified_official");
    expect(result.summary.en).toBe("Verified by Fujairah Finance Department");
    expect(result.seal).toMatchObject({
      result: "valid_match",
      verdict: "verified_official",
      sender_id: "FujFinance",
      entity: { slug: "fujairah-finance" },
    });
    expect(result.highlights).toEqual([]);
    expect(result.official_alternative).toBeNull();
    expect(result.reasons.map((reason) => reason.code)).toEqual([
      "seal_valid",
      "official_match",
    ]);
  });

  it("the copy attack is Suspicious: Seal does not match", async () => {
    const result = await check(COPY_ATTACK_SMS);
    expect(result.verdict).toBe("suspicious");
    expect(result.summary.en).toBe(
      "Seal does not match. This is likely a scam.",
    );
    expect(result.seal?.result).toBe("text_mismatch");
    // Detection is not human confirmation, even though the link is a confirmed fake.
    expect(result.case_ref).toBeNull();
    expectHighlightsMatchText(result);
    expect(result.highlights[result.highlights.length - 1]).toMatchObject({
      category: "seal_mismatch",
      text: "Burhan code: 7K4Q-2M9X",
    });
  });

  it("a harmless message with no links is Not verified", async () => {
    const result = await check("Hi mum, running late, see you at 7");
    expect(result).toMatchObject({
      verdict: "not_verified",
      risk_band: "not_verified",
    });
    expect(result.highlights).toEqual([]);
    expect(result.reasons).toHaveLength(1);
    expect(result.case_ref).toBeNull();
  });

  it("a message that links only to fujairah.ae is Verified official", async () => {
    const result = await check("Pay your fees at https://fujairah.ae");
    expect(result.verdict).toBe("verified_official");
    expect(result.indicators).toEqual([
      { type: "domain", value: "fujairah.ae", status: "official" },
    ]);
    expect((await check("See www.fujairah.ae/en for services")).verdict).toBe(
      "verified_official",
    );
  });

  it("a government claim with no code is Suspicious", async () => {
    const result = await check(
      "Fujairah Finance Department: please call us about your account.",
    );
    expect(result.verdict).toBe("suspicious");
    expect(result.summary.en).toBe(
      "Government messages carry a Burhan Seal. This one does not.",
    );
  });

  it("an official link does not rescue a message with an unknown code or a card request", async () => {
    expect(
      (
        await check(
          "Fujairah Finance: pay at fujairah.ae. Burhan code: 9ZZZ-0000",
        )
      ).verdict,
    ).toBe("suspicious");
    expect(
      (await check("Enter your card number at https://fujairah.ae")).verdict,
    ).not.toBe("verified_official");
  });

  it("a placeholder Registry entry is neither proof nor a warning sign", async () => {
    // mof.gov.ae is verified in the seed (task T1.02); turn it back into a placeholder here.
    const channel = getStore().channels.find(
      (row) => row.value === "https://mof.gov.ae",
    );
    if (!channel) throw new Error("mof.gov.ae channel missing");
    Object.assign(channel, { is_placeholder: true, verified_at: null });
    const result = await check("Read more at mof.gov.ae");
    expect(result.verdict).toBe("not_verified");
    expect(result.highlights).toEqual([]);
    expect(result.reasons[0].code).toBe("listed_unverified");
  });

  it("a verified federal website counts as official", async () => {
    expect((await check("Read more at mof.gov.ae")).verdict).toBe(
      "verified_official",
    );
  });

  it("stores an anonymous check record with hashes, never the text", async () => {
    await check(HERO_SMS_EN);
    const checks = getStore().checks;
    expect(checks).toHaveLength(1);
    expect(checks[0]).toMatchObject({
      verdict: "confirmed_fake",
      input_type: "sms",
      language: "en",
    });
    expect(checks[0].indicator_hashes[0]).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(checks)).not.toContain("refund");
  });
});

describe("the stand-in analyzer", () => {
  const registry = () => buildAnalyzerRegistry();

  it("extracts links, UAE phones, IBANs, and Burhan codes", () => {
    const found = extract(
      "Call +971 50 555 0101 or 050-555-0102, pay AE00 0000 0000 0000 0000 001 at hxxps://fujairah-refund[.]com/pay?id=1. Burhan code: 7K4Q-2M9X",
    );
    expect(found.phones.map((item) => item.e164)).toEqual([
      "+971505550101",
      "+971505550102",
    ]);
    expect(found.ibans).toMatchObject([
      { value: "AE000000000000000000001", valid: false },
    ]);
    expect(found.links).toMatchObject([
      {
        host: "fujairah-refund.com",
        registrable: "fujairah-refund.com",
        url: "https://fujairah-refund.com/pay?id=1",
      },
    ]);
    expect(found.seal?.code).toBe("7K4Q2M9X");
  });

  it("does not mistake ordinary punctuation for links", () => {
    expect(
      extract(
        "Fee of AED 1,200.50 is due on 30.11.2026 at 10 a.m. Thanks.Regards",
      ).links,
    ).toEqual([]);
    expect(
      extract("Pay only through fujairah.ae. Thank you").links.map(
        (item) => item.host,
      ),
    ).toEqual(["fujairah.ae"]);
  });

  it.each([
    ["fujairah-refund.com", "combosquat", "combosquat"],
    ["fujairahpay.com", "combosquat", "combosquat"],
    ["fujirah.ae", "typo", "close_match"],
    ["fujairah.com", "tld_swap", "close_match"],
    ["fuj-airah.ae", "hyphenation", "close_match"],
    ["fuja1rah.ae", "homoglyph", "close_match"],
    ["xn--fujirah-4fg.ae", "homoglyph", "close_match"],
    ["fujairah.ae.secure-pay.xyz", "subdomain_abuse", "combosquat"],
    ["fujeirah-finance.com", "combosquat", "combosquat"],
  ])(
    "sees %s as a look-alike of fujairah.ae (%s)",
    (domain, technique, kind) => {
      const { analysis } = analyzeText(`Visit https://${domain}/x`, registry());
      expect(analysis.nearest_official).toMatchObject({
        official_domain: "fujairah.ae",
        technique,
      });
      expect(analysis.lookalike).toBe(kind);
      expect(
        analysis.red_flags.some(
          (flag) =>
            flag.category === "lookalike_domain" &&
            flag.severity === "critical",
        ),
      ).toBe(true);
    },
  );

  it("does not call unrelated or official addresses look-alikes", () => {
    for (const domain of [
      "example.com",
      "fujairah.ae",
      "pay.fujairah.ae",
      "tax-help.example",
    ]) {
      const { analysis } = analyzeText(`Visit https://${domain}/x`, registry());
      expect(analysis.nearest_official).toBeNull();
    }
  });

  it("flags shortened links and links that are not in the Registry", () => {
    const short = analyzeText("urgent: http://bit.ly/abc", registry()).analysis
      .red_flags;
    expect(short.map((flag) => flag.category).sort()).toEqual([
      "shortened_link",
      "urgency",
    ]);
    const other = analyzeText("see https://example.com/page", registry())
      .analysis.red_flags;
    expect(other).toMatchObject([
      {
        category: "suspicious_link",
        severity: "high",
        matched_text: "example.com",
      },
    ]);
  });

  it("finds payment and credential requests in English and Arabic", () => {
    const categories = (text: string) =>
      analyzeText(text, registry()).analysis.red_flags.map(
        (flag) => flag.category,
      );
    expect(categories("Pay now and enter your OTP")).toEqual([
      "payment_request",
      "credential_request",
    ]);
    expect(categories("ادفع الآن وأدخل رمز التحقق")).toEqual([
      "payment_request",
      "credential_request",
    ]);
    expect(
      categories("Your trade licence fee of AED 1,200 is due on 30 Nov 2026."),
    ).toEqual([]);
  });
});

describe("POST /api/verify/check", () => {
  it("returns the result in the envelope", async () => {
    const response = await checkRoute(
      apiRequest("/api/verify/check", { body: { text: HERO_SMS_EN } }),
      {},
    );
    const body = await readEnvelope<CheckResult>(response);
    expect(body.status).toBe(200);
    expect(body.data?.verdict).toBe("confirmed_fake");
  });

  it("rejects empty input with a plain message", async () => {
    const response = await checkRoute(
      apiRequest("/api/verify/check", { body: { text: "  " } }),
      {},
    );
    const body = await readEnvelope(response);
    expect(body.status).toBe(400);
    expect(body.error?.code).toBe("VALIDATION_ERROR");
  });

  it("streams each step as it starts and finishes, then the result", async () => {
    const response = await checkRoute(
      apiRequest("/api/verify/check?stream=1", { body: { text: HERO_SMS_AR } }),
      {},
    );
    expect(response.headers.get("content-type")).toContain(
      "application/x-ndjson",
    );
    const lines = (await response.text()).trim().split("\n");
    const events = lines.map((line) =>
      checkStreamEventSchema.parse(JSON.parse(line)),
    );
    const steps = events.flatMap((event) =>
      event.type === "step" ? [`${event.id}:${event.status}`] : [],
    );
    expect(steps).toEqual(
      CHECK_STEP_IDS.flatMap((id) => [`${id}:started`, `${id}:done`]),
    );
    const last = events[events.length - 1];
    expect(last.type === "result" && last.data.verdict).toBe("confirmed_fake");
    expect(events).toHaveLength(11);
  });
});
