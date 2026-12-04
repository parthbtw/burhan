import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { investigationEventSchema } from "@/lib/contracts";
import { isValidIban } from "@/lib/demo/analyzer";
import {
  HERO_CASE_ID,
  HERO_DOMAIN,
  HERO_IBAN,
  HERO_SERVER_IP,
  HERO_SMS_AR,
  HERO_SMS_EN,
} from "@/lib/demo/fixtures/scenario";
import { seed } from "@/lib/demo/seed";
import { DEMO_NOW } from "./helpers";

const MINUTE = 60_000;
const minutesAgo = (iso: string | null) =>
  Math.round((DEMO_NOW.getTime() - new Date(iso as string).getTime()) / MINUTE);

const DOCUMENTATION_RANGES = [
  /^192\.0\.2\.\d+$/,
  /^198\.51\.100\.\d+$/,
  /^203\.0\.113\.\d+$/,
];

describe("seed(now)", () => {
  const data = seed(DEMO_NOW);

  it("is pure: the same now gives the same data", () => {
    expect(JSON.stringify(seed(DEMO_NOW))).toBe(JSON.stringify(data));
    const later = seed(new Date(DEMO_NOW.getTime() + 3_600_000));
    expect(later.cases[0].first_live_at).not.toBe(data.cases[0].first_live_at);
  });

  it("marks every record as demo data", () => {
    const tables = [
      data.entities,
      data.channels,
      data.partners,
      data.indicators,
      data.signals,
      data.cases,
      data.takedowns,
      data.lookalikes,
      data.alerts,
      data.seals,
    ];
    for (const table of tables) {
      expect(table.length).toBeGreaterThan(0);
      for (const row of table)
        expect((row as { is_demo: boolean }).is_demo).toBe(true);
    }
  });

  it("seeds the hero case with times relative to now", () => {
    const hero = data.cases.find((row) => row.id === HERO_CASE_ID);
    expect(hero).toMatchObject({
      ref: "BRH-2026-0107",
      title: "Fee refund SMS campaign",
      status: "verified",
      severity: "critical",
      owner_name: "Aisha",
      neutralized_at: null,
    });
    expect(minutesAgo(hero?.first_live_at ?? null)).toBe(6 * 60 + 16);
    expect(minutesAgo(hero?.identified_at ?? null)).toBe(25);
    expect(minutesAgo(hero?.created_at ?? null)).toBe(5 * 60 + 57);
    expect(minutesAgo(hero?.first_seen_at ?? null)).toBe(59 * 60 + 18);
  });

  it("seeds 40 citizen reports in English and Arabic over the last 6 hours", () => {
    const reports = data.signals.filter(
      (row) => row.case_id === HERO_CASE_ID && row.source === "citizen_report",
    );
    expect(reports).toHaveLength(40);
    expect(
      reports.filter((row) => row.language === "ar").length,
    ).toBeGreaterThanOrEqual(10);
    expect(
      reports.filter((row) => row.language === "en").length,
    ).toBeGreaterThanOrEqual(20);
    expect(reports[0].content_redacted).toBe(HERO_SMS_EN);
    expect(reports.some((row) => row.content_redacted === HERO_SMS_AR)).toBe(
      true,
    );
    expect(
      new Set(reports.map((row) => row.content_redacted)).size,
    ).toBeGreaterThanOrEqual(6);
    const ages = reports.map((row) => minutesAgo(row.created_at));
    expect(ages[0]).toBe(5 * 60 + 59);
    expect(Math.min(...ages)).toBeGreaterThan(0);
    expect(Math.max(...ages)).toBeLessThanOrEqual(6 * 60);
    for (let i = 1; i < ages.length; i++)
      expect(ages[i]).toBeLessThan(ages[i - 1]);
    expect(
      reports.every(
        (row) => row.anonymous && row.consent && !row.contact_provided,
      ),
    ).toBe(true);
    expect(new Set(reports.map((row) => row.tracking_code)).size).toBe(40);
  });

  it("keeps the sister domains out of the case until an analyst accepts the findings", () => {
    const inCase = data.caseIndicators
      .filter((row) => row.case_id === HERO_CASE_ID)
      .map((row) => row.indicator_id);
    expect(inCase).toContain(`domain:${HERO_DOMAIN}`);
    expect(inCase).not.toContain("domain:fujairahpay.com");
    const hero = data.indicators.find(
      (row) => row.id === `domain:${HERO_DOMAIN}`,
    );
    expect(hero).toMatchObject({
      status: "confirmed_fake",
      confirmed_by: "Aisha",
    });
    expect(
      data.indicators.find((row) => row.id === "domain:fujairahpay.com")
        ?.status,
    ).toBe("suspicious");
  });

  it("uses safe demo values: a failing IBAN, documentation IPs, fictional historical domains", () => {
    expect(isValidIban(HERO_IBAN)).toBe(false);
    // A known valid example IBAN, to prove the checker can say yes.
    expect(isValidIban("GB82 WEST 1234 5698 7654 32")).toBe(true);
    expect(
      DOCUMENTATION_RANGES.some((range) => range.test(HERO_SERVER_IP)),
    ).toBe(true);
    for (const row of data.indicators.filter((item) => item.type === "ip")) {
      expect(DOCUMENTATION_RANGES.some((range) => range.test(row.value))).toBe(
        true,
      );
    }
    for (const row of data.indicators.filter((item) => item.type === "iban")) {
      expect(isValidIban(row.value)).toBe(false);
    }
    const closedIds = new Set(
      data.cases.filter((row) => row.status === "closed").map((row) => row.id),
    );
    const historical = data.caseIndicators
      .filter((row) => closedIds.has(row.case_id))
      .map((row) =>
        data.indicators.find((item) => item.id === row.indicator_id),
      );
    for (const row of historical) {
      if (row?.type === "domain")
        expect(row.value.endsWith(".example")).toBe(true);
    }
  });

  it("seeds the Registry with sources, and placeholders where unverified", () => {
    expect(data.entities.map((row) => row.slug)).toEqual([
      "fujairah-finance",
      "fujairah-government",
      "ministry-of-finance",
      "federal-tax-authority",
      "tdra",
      "uae-pass",
    ]);
    const finance = data.entities[0];
    expect(finance).toMatchObject({
      seal_adopted: true,
      name_ar: "دائرة المالية بحكومة الفجيرة",
    });
    for (const channel of data.channels) {
      if (channel.is_placeholder) continue;
      expect(channel.source_url).toBeTruthy();
      expect(channel.verified_at).toBeTruthy();
    }
    const verified = data.channels.filter((row) => !row.is_placeholder);
    // Checked against the official pages on 10 Nov 2026 (task T1.02).
    expect(verified.map((row) => row.display_value)).toEqual([
      "fujairah.ae",
      "fujairah.ae",
      "mof.gov.ae",
      "tax.gov.ae",
      "tdra.gov.ae",
      "uaepass.ae",
      "800385",
      "800533336",
      "80082923",
      "800 12",
    ]);
    // The Finance Department hotline is not verified, so no number is shown.
    const hotline = data.channels.find(
      (row) =>
        row.channel_type === "phone_number" && row.entity_id === finance.id,
    );
    expect(hotline?.is_placeholder).toBe(true);
    expect(hotline?.display_value).not.toMatch(/\d/);
  });

  it("seeds personas, partners, seals, warnings, look-alikes, and data sources", () => {
    expect(data.demoUsers.map((row) => row.id)).toEqual([
      "analyst-aisha",
      "legal-reviewer",
      "comms-officer",
      "partner-hosting",
      "partner-registrar",
      "partner-telecom",
      "partner-bank",
    ]);
    expect(
      data.partners
        .filter((row) => row.on_burhan)
        .map((row) => [row.partner_type, row.sla_hours]),
    ).toEqual([
      ["hosting", 4],
      ["registrar", 24],
      ["telecom", 4],
      ["bank", 24],
    ]);
    expect(data.partners.every((row) => row.name.endsWith("(simulated)"))).toBe(
      true,
    );
    expect(data.seals.map((row) => row.code)).toEqual(["7K4Q2M9X", "3H8D5T2W"]);
    expect(new Date(data.seals[1].expires_at).getTime()).toBeLessThan(
      DEMO_NOW.getTime(),
    );
    expect(data.alerts.map((row) => [row.title_en, row.status])).toEqual([
      ["Fake parking fine messages", "published"],
      ["Fake fee refund messages", "draft"],
    ]);
    expect(data.lookalikes).toHaveLength(30);
    expect(
      data.lookalikes.find((row) => row.candidate === HERO_DOMAIN),
    ).toMatchObject({
      risk: "critical",
      fuzzer: "combosquat",
      has_website: true,
    });
    const defensive = data.lookalikes
      .filter((row) => row.defensive_flag)
      .map((row) => row.candidate);
    for (const name of [
      "fujirah.ae",
      "fujairrah.ae",
      "gov-fujairah.com",
      "fujairah-finance.net",
    ]) {
      expect(defensive).toContain(name);
    }
    expect(
      data.lookalikes.some((row) => row.candidate === "fujairah-gov-pay.com"),
    ).toBe(false);
    expect(data.dataSources.map((row) => row.portal)).toEqual([
      "Fujairah Statistics Center",
      "Bayanat",
    ]);
    // Every open data row is a real, cited dataset (task T1.10).
    for (const row of data.dataSources) {
      expect(row.status).toBe("retrieved");
      expect(row.url).toMatch(/^https:\/\//);
      expect(row.retrieved_at).toBe("2026-11-10");
    }
    expect(data.dataSources[0].used_for).toContain("314,829");
    expect(data.dataSources[1].used_for).toContain("804,703");
    expect(data.kpiBaselines.map((row) => row.value_hours)).toEqual([20, 24.8]);
  });

  it("contains no em or en dashes", () => {
    expect(JSON.stringify(data)).not.toMatch(/[\u2013\u2014]/);
  });
});

describe("investigation replay fixture", () => {
  const file = JSON.parse(
    readFileSync(
      join(
        __dirname,
        "..",
        "..",
        "..",
        "data",
        "demo",
        "replays",
        "fee-refund-investigation.json",
      ),
      "utf8",
    ),
  ) as { total_ms: number; events: Array<{ at_ms: number; event: unknown }> };
  const events = file.events.map((item) =>
    investigationEventSchema.parse(item.event),
  );

  it("has the 10 steps of DEMO_FACTS in order, each started then completed", () => {
    const started = events.flatMap((event) =>
      event.event === "step_started" ? [event] : [],
    );
    expect(started.map((event) => event.tool)).toEqual([
      "rdap_lookup",
      "dns_lookup",
      "ip_owner",
      "cert_search",
      "safe_fetch",
      "screenshot",
      "extract_entities",
      "registry_compare",
      "find_related",
      "submit_report",
    ]);
    expect(started[0].narration_en).toBe(
      "Checking who registered fujairah-refund.com",
    );
    expect(started.every((event) => event.narration_ar.length > 0)).toBe(true);
    const order = events.flatMap((event) =>
      event.event === "step_started" || event.event === "step_completed"
        ? [`${event.event}:${event.step_no}`]
        : [],
    );
    expect(order).toEqual(
      Array.from({ length: 10 }, (_, i) => [
        `step_started:${i + 1}`,
        `step_completed:${i + 1}`,
      ]).flat(),
    );
  });

  it("takes about 30 seconds with timings that only move forward", () => {
    expect(file.total_ms).toBeGreaterThanOrEqual(28_000);
    expect(file.total_ms).toBeLessThanOrEqual(32_000);
    const times = file.events.map((item) => item.at_ms);
    for (let i = 1; i < times.length; i++)
      expect(times[i]).toBeGreaterThanOrEqual(times[i - 1]);
    expect(times[times.length - 1]).toBe(file.total_ms);
  });

  it("finds the sister sites and the IBAN, and ends with a report and done", () => {
    const nodes = events.flatMap((event) =>
      event.event === "graph_update" ? event.nodes : [],
    );
    const ids = nodes.map((node) => node.id);
    for (const id of [
      "domain:fujairah-fees.net",
      "domain:fujairahpay.com",
      "ip:203.0.113.24",
      "iban:AE000000000000000000001",
    ]) {
      expect(ids).toContain(id);
    }
    const edges = events.flatMap((event) =>
      event.event === "graph_update" ? event.edges : [],
    );
    for (const edge of edges) {
      expect(edge.id).toBe(`${edge.source}|${edge.relation}|${edge.target}`);
    }
    const report = events.find((event) => event.event === "report");
    expect(report?.event === "report" && report.report).toMatchObject({
      verdict_suggestion: "likely_impersonation",
      confidence: 0.92,
    });
    expect(events[events.length - 1].event).toBe("done");
  });
});
