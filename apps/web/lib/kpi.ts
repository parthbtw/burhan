// KPI maths, as pure functions over case and takedown rows.
import type { KpisResponse } from "@/lib/contracts";

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

export const KPI_WINDOW_DAYS = 28;
export const KPI_TREND_WEEKS = 9;
export const KPI_TARGETS = {
  time_to_identify: 0.7,
  exposure_period: 0.5,
} as const;

export interface KpiCase {
  status: string;
  first_seen_at: string | null;
  first_live_at: string | null;
  identified_at: string | null;
  neutralized_at: string | null;
}

export interface KpiTakedown {
  status: string;
  sent_at: string | null;
  acknowledged_at: string | null;
}

export interface KpiBaseline {
  metric: "time_to_identify" | "exposure_period";
  value_hours: number;
  source_note: string;
}

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

export function hoursBetween(from: string, to: string | Date): number {
  const end = typeof to === "string" ? new Date(to) : to;
  return (end.getTime() - new Date(from).getTime()) / HOUR_MS;
}

function round(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

// Time to identify: identified_at minus first_seen_at. Null until a person has identified the case.
export function timeToIdentifyHours(row: KpiCase): number | null {
  if (!row.identified_at || !row.first_seen_at) return null;
  return hoursBetween(row.first_seen_at, row.identified_at);
}

// Exposure period: neutralized_at minus first_live_at, for confirmed cases only.
// A confirmed case that is still live counts up to now.
export function exposureHours(row: KpiCase, now: Date): number | null {
  if (!row.identified_at || !row.first_live_at) return null;
  return hoursBetween(row.first_live_at, row.neutralized_at ?? now);
}

// Reduction against the baseline: 1 minus (current median divided by baseline median).
export function reductionAgainstBaseline(
  currentMedianHours: number | null,
  baselineHours: number,
): number | null {
  if (currentMedianHours === null || baselineHours <= 0) return null;
  return 1 - currentMedianHours / baselineHours;
}

interface Sample {
  // When the measured period ended: this places the sample in a week.
  at: number;
  hours: number;
}

function samples(
  cases: KpiCase[],
  metric: "time_to_identify" | "exposure_period",
  now: Date,
): Sample[] {
  const out: Sample[] = [];
  for (const row of cases) {
    if (metric === "time_to_identify") {
      const hours = timeToIdentifyHours(row);
      if (hours !== null && row.identified_at) {
        out.push({ at: new Date(row.identified_at).getTime(), hours });
      }
    } else {
      const hours = exposureHours(row, now);
      if (hours !== null) {
        const end = row.neutralized_at ? new Date(row.neutralized_at) : now;
        out.push({ at: end.getTime(), hours });
      }
    }
  }
  return out;
}

function dubaiDate(time: number): string {
  // Dubai is UTC+4 all year.
  return new Date(time + 4 * HOUR_MS).toISOString().slice(0, 10);
}

// Weekly medians, oldest week first. Weeks are 7-day blocks counted back from now, and each
// is labelled with its first day (Dubai date). A week without cases has a null median.
export function weeklyTrend(
  cases: KpiCase[],
  metric: "time_to_identify" | "exposure_period",
  now: Date,
  weeks: number = KPI_TREND_WEEKS,
): Array<{ period: string; median_hours: number | null }> {
  const all = samples(cases, metric, now);
  const trend: Array<{ period: string; median_hours: number | null }> = [];
  for (let week = weeks - 1; week >= 0; week--) {
    const end = now.getTime() - week * 7 * DAY_MS;
    const start = end - 7 * DAY_MS;
    const inWeek = all
      .filter((sample) => sample.at > start && sample.at <= end)
      .map((sample) => sample.hours);
    const value = median(inWeek);
    trend.push({
      period: dubaiDate(start),
      median_hours: value === null ? null : round(value, 1),
    });
  }
  return trend;
}

export function currentMedianHours(
  cases: KpiCase[],
  metric: "time_to_identify" | "exposure_period",
  now: Date,
  windowDays: number = KPI_WINDOW_DAYS,
): number | null {
  const start = now.getTime() - windowDays * DAY_MS;
  const value = median(
    samples(cases, metric, now)
      .filter((sample) => sample.at > start && sample.at <= now.getTime())
      .map((sample) => sample.hours),
  );
  return value === null ? null : round(value, 1);
}

const PENDING_TAKEDOWN_STATUSES = new Set([
  "sent",
  "received",
  "in_progress",
  "need_info",
  "escalated",
]);

export function pendingTakedowns(takedowns: KpiTakedown[]): number {
  return takedowns.filter((row) => PENDING_TAKEDOWN_STATUSES.has(row.status))
    .length;
}

// Partner acknowledgement time: acknowledged_at minus sent_at, median over all requests.
export function partnerAckMedianHours(takedowns: KpiTakedown[]): number | null {
  const value = median(
    takedowns
      .filter((row) => row.sent_at && row.acknowledged_at)
      .map((row) =>
        hoursBetween(row.sent_at as string, row.acknowledged_at as string),
      ),
  );
  return value === null ? null : round(value, 4);
}

export function computeKpis(input: {
  cases: KpiCase[];
  takedowns: KpiTakedown[];
  baselines: KpiBaseline[];
  now: Date;
}): KpisResponse {
  const metric = (name: "time_to_identify" | "exposure_period") => {
    const baseline = input.baselines.find((row) => row.metric === name);
    const baselineHours = baseline?.value_hours ?? 0;
    const current = currentMedianHours(input.cases, name, input.now);
    const reduction = reductionAgainstBaseline(current, baselineHours);
    return {
      current_median_hours: current,
      baseline_median_hours: baselineHours,
      reduction: reduction === null ? null : round(reduction, 2),
      target_reduction: KPI_TARGETS[name],
      baseline_note: baseline?.source_note ?? "",
      trend: weeklyTrend(input.cases, name, input.now),
    };
  };
  return {
    time_to_identify: metric("time_to_identify"),
    exposure_period: metric("exposure_period"),
    open_cases: input.cases.filter((row) => row.status !== "closed").length,
    pending_takedowns: pendingTakedowns(input.takedowns),
    partner_ack_median_hours: partnerAckMedianHours(input.takedowns),
    window_days: KPI_WINDOW_DAYS,
  };
}
