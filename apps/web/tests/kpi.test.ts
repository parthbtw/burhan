import { describe, expect, it } from "vitest";
import { HERO_CASE_ID } from "@/lib/demo/fixtures/scenario";
import { seed } from "@/lib/demo/seed";
import {
  computeKpis,
  currentMedianHours,
  exposureHours,
  hoursBetween,
  median,
  partnerAckMedianHours,
  pendingTakedowns,
  reductionAgainstBaseline,
  timeToIdentifyHours,
  weeklyTrend,
  type KpiCase,
} from "@/lib/kpi";
import { DEMO_NOW } from "./helpers";

const HOUR = 3_600_000;
const at = (hoursAgo: number) =>
  new Date(DEMO_NOW.getTime() - hoursAgo * HOUR).toISOString();

describe("KPI building blocks", () => {
  it("takes the median of odd and even lists", () => {
    expect(median([])).toBeNull();
    expect(median([7])).toBe(7);
    expect(median([9, 1, 5])).toBe(5);
    expect(median([4, 1, 3, 2])).toBe(2.5);
  });

  it("measures hours between two times", () => {
    expect(hoursBetween(at(6), at(0.5))).toBeCloseTo(5.5, 10);
  });

  it("computes time to identify and exposure per case", () => {
    const row: KpiCase = {
      status: "closed",
      first_seen_at: at(30),
      first_live_at: at(29),
      identified_at: at(20),
      neutralized_at: at(15),
    };
    expect(timeToIdentifyHours(row)).toBeCloseTo(10, 10);
    expect(exposureHours(row, DEMO_NOW)).toBeCloseTo(14, 10);
    // A confirmed case that is still live counts up to now.
    expect(
      exposureHours({ ...row, neutralized_at: null }, DEMO_NOW),
    ).toBeCloseTo(29, 10);
    // Not identified yet: no time to identify, and not a confirmed case for exposure.
    const open = { ...row, identified_at: null, neutralized_at: null };
    expect(timeToIdentifyHours(open)).toBeNull();
    expect(exposureHours(open, DEMO_NOW)).toBeNull();
  });

  it("computes the reduction against a baseline", () => {
    expect(reductionAgainstBaseline(5.6, 20)).toBeCloseTo(0.72, 10);
    expect(reductionAgainstBaseline(11.4, 24.8)).toBeCloseTo(0.5403, 4);
    expect(reductionAgainstBaseline(null, 20)).toBeNull();
  });

  it("counts pending takedowns and the partner acknowledgement median", () => {
    const rows = [
      { status: "draft", sent_at: null, acknowledged_at: null },
      { status: "sent", sent_at: at(2), acknowledged_at: null },
      { status: "received", sent_at: at(2), acknowledged_at: at(1.5) },
      { status: "resolved", sent_at: at(5), acknowledged_at: at(4.75) },
      { status: "cant_act", sent_at: at(5), acknowledged_at: at(4) },
    ];
    expect(pendingTakedowns(rows)).toBe(2);
    expect(partnerAckMedianHours(rows)).toBeCloseTo(0.5, 4);
    expect(partnerAckMedianHours([])).toBeNull();
  });
});

describe("KPIs of the seeded demo", () => {
  const data = seed(DEMO_NOW);
  const kpis = () =>
    computeKpis({
      cases: data.cases,
      takedowns: data.takedowns,
      baselines: data.kpiBaselines,
      now: DEMO_NOW,
    });

  it("matches DEMO_FACTS: 5.6 h against 20.0 h and 11.4 h against 24.8 h", () => {
    const result = kpis();
    expect(result.time_to_identify).toMatchObject({
      current_median_hours: 5.6,
      baseline_median_hours: 20,
      reduction: 0.72,
      target_reduction: 0.7,
    });
    expect(result.exposure_period).toMatchObject({
      current_median_hours: 11.4,
      baseline_median_hours: 24.8,
      reduction: 0.54,
      target_reduction: 0.5,
    });
    expect(result.time_to_identify.baseline_note).toBe(
      "Assumed baseline for the demo. To be validated in the pilot.",
    );
    expect(result.open_cases).toBe(3);
    expect(result.pending_takedowns).toBe(0);
    expect((result.partner_ack_median_hours ?? 0) * 60).toBeCloseTo(22, 1);
  });

  it("has 15 closed historical cases over the last 60 days", () => {
    const closed = data.cases.filter((row) => row.status === "closed");
    expect(closed).toHaveLength(15);
    for (const row of closed) {
      const age = hoursBetween(row.identified_at as string, DEMO_NOW) / 24;
      expect(age).toBeGreaterThan(0);
      expect(age).toBeLessThan(60);
      expect(row.closed_at && row.closed_at < DEMO_NOW.toISOString()).toBe(
        true,
      );
    }
  });

  it("shows weekly medians falling from about 19 hours to about 5 hours", () => {
    const trend = weeklyTrend(data.cases, "time_to_identify", DEMO_NOW);
    expect(trend).toHaveLength(9);
    const values = trend.map((point) => point.median_hours as number);
    expect(values.every((value) => value !== null)).toBe(true);
    expect(values[0]).toBeCloseTo(19.2, 1);
    expect(values[values.length - 1]).toBeCloseTo(5.2, 1);
    for (let i = 1; i < values.length - 1; i++) {
      expect(values[i]).toBeLessThanOrEqual(values[i - 1]);
    }
    const exposure = weeklyTrend(data.cases, "exposure_period", DEMO_NOW).map(
      (point) => point.median_hours as number,
    );
    expect(exposure[0]).toBeGreaterThan(24);
    expect(exposure[exposure.length - 1]).toBeLessThan(10);
    for (let i = 1; i < exposure.length; i++) {
      expect(exposure[i]).toBeLessThanOrEqual(exposure[i - 1]);
    }
  });

  it("keeps the medians when the hero case is neutralized or stays live for hours", () => {
    const withHero = (change: Partial<KpiCase>) =>
      data.cases.map((row) =>
        row.id === HERO_CASE_ID ? { ...row, ...change } : row,
      );
    const takenDown = withHero({
      neutralized_at: DEMO_NOW.toISOString(),
      status: "monitoring",
    });
    expect(currentMedianHours(takenDown, "exposure_period", DEMO_NOW)).toBe(
      11.4,
    );
    expect(currentMedianHours(takenDown, "time_to_identify", DEMO_NOW)).toBe(
      5.6,
    );
    const later = new Date(DEMO_NOW.getTime() + 9 * HOUR);
    expect(currentMedianHours(data.cases, "exposure_period", later)).toBe(11.4);
  });
});
