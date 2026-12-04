"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, ChevronRight } from "lucide-react";
import { Ev } from "@/components/shared/evidence";
import { useLive } from "@/lib/client/api";
import type { CaseSummary, KpisResponse } from "@/lib/contracts";
import { ExposureCell, PageHead, bySeverity, caseHref, isLive } from "../bits";
import { TrendChart } from "../charts";
import { fullStamp, oneDecimal, percent, shortDay } from "../format";
import { useT, useWhen } from "../hooks";
import { CaseStatusPill, LoadError, Loaded, Seg, SeverityPill, SkelLines } from "../ui";

type Metric = KpisResponse["time_to_identify"];
type Measure = "tti" | "exposure";

function MetricDelta({ metric, days }: { metric: Metric; days: number }) {
  const { rich } = useT("overview.kpi");
  const baseline = oneDecimal(metric.baseline_median_hours);
  const target = percent(metric.target_reduction);
  if (metric.reduction === null) return <>{rich("noData", { days, baseline })}</>;
  if (metric.reduction < 0) {
    return <>{rich("higher", { pct: percent(-metric.reduction), baseline, target })}</>;
  }
  const key = metric.reduction >= metric.target_reduction ? "lower" : "lowerMiss";
  return <>{rich(key, { pct: percent(metric.reduction), baseline, target })}</>;
}

function ChartCard({
  measure,
  metric,
  picked,
}: {
  measure: Measure;
  metric: Metric;
  picked: boolean;
}) {
  const { t } = useT("overview.chart");
  const target = metric.baseline_median_hours * (1 - metric.target_reduction);
  const known = metric.trend.filter((point) => point.median_hours !== null);
  const first = known[0];
  const last = known[known.length - 1];
  const week = (period: string) => shortDay(`${period}T12:00:00+04:00`);
  return (
    <div className="b-card" data-pick={picked} data-chart>
      <div className="b-card__head">
        <h2 className="b-h3">{t(`${measure}Title`)}</h2>
        <span className="b-small">{t("range", { weeks: metric.trend.length })}</span>
      </div>
      {first && last ? (
        <TrendChart
          trend={metric.trend}
          baselineHours={metric.baseline_median_hours}
          targetHours={target}
          baselineLabel={t("baseline", { value: oneDecimal(metric.baseline_median_hours) })}
          targetLabel={t("target", {
            value: oneDecimal(target),
            pct: percent(metric.target_reduction),
          })}
          seriesLabel={t(`${measure}Series`)}
          ariaLabel={t(`${measure}Aria`, {
            first: oneDecimal(first.median_hours ?? 0),
            firstWeek: week(first.period),
            last: oneDecimal(last.median_hours ?? 0),
            lastWeek: week(last.period),
            baseline: oneDecimal(metric.baseline_median_hours),
            target: oneDecimal(target),
          })}
        />
      ) : (
        <p className="b-muted">{t("empty")}</p>
      )}
      <p className="b-small" style={{ marginTop: 10 }}>
        {metric.baseline_note}
      </p>
    </div>
  );
}

export function OverviewScreen() {
  const { t, rich } = useT("overview");
  const cols = useT("cols").t;
  const common = useT("common").t;
  const severityLower = useT("status.severityLower").t;
  const when = useWhen();
  const kpis = useLive<KpisResponse>("/api/command/kpis");
  const cases = useLive<{ cases: CaseSummary[] }>("/api/command/cases");
  const [measure, setMeasure] = useState<Measure>("tti");

  const error = kpis.error ?? cases.error;
  const all = cases.data?.cases ?? [];
  const open = all.filter((item) => item.status !== "closed");
  const live = all.filter(isLive).sort(bySeverity)[0];
  const closed = all.length - open.length;
  const ready = Boolean(kpis.data && cases.data);

  let finding = null;
  if (ready) {
    if (live && live.first_live_at) {
      const duration = when.span(when.now - new Date(live.first_live_at).getTime());
      finding = rich(live.status === "verified" ? "findingLiveUnsent" : "findingLiveSent", {
        severity: severityLower(live.severity),
        ref: live.ref,
        duration,
      });
    } else {
      finding = t("findingClear", { open: open.length });
    }
  }

  const severityParts = (["critical", "high", "medium", "low"] as const).flatMap((severity) => {
    const count = open.filter((item) => item.severity === severity).length;
    return count > 0 ? [{ severity, count }] : [];
  });

  return (
    <div className="b-page">
      <PageHead
        title={t("title")}
        finding={finding}
        actions={
          <>
            {when.now > 0 ? (
              <span className="b-small">{t("dubaiTime", { stamp: fullStamp(when.now) })}</span>
            ) : null}
            {live ? (
              <Link className="b-btn b-btn--primary" href={caseHref(live.ref)}>
                <span>{rich("openCase", { ref: live.ref })}</span>
                <ArrowRight className="b-icon b-icon--dir" aria-hidden />
              </Link>
            ) : (
              <Link className="b-btn b-btn--primary" href="/command/cases">
                {t("viewCases")}
                <ArrowRight className="b-icon b-icon--dir" aria-hidden />
              </Link>
            )}
          </>
        }
      />

      {error ? (
        <LoadError
          title={t("errorTitle")}
          message={error.message}
          onRetry={() => {
            kpis.refresh();
            cases.refresh();
          }}
        />
      ) : null}

      <Loaded
        ready={ready}
        className="b-stack"
        style={{ gap: 24 }}
        skeleton={
          <div className="b-stack" style={{ gap: 24 }}>
            <div className="b-card">
              <SkelLines rows={3} />
            </div>
            <div className="b-card">
              <SkelLines rows={5} />
            </div>
          </div>
        }
      >
        {kpis.data && cases.data ? (
          <div className="b-stack" style={{ gap: 24 }}>
            <div className="b-kpis c-kpi-tiles">
              <div className="b-kpi b-tile--lavender-soft">
                <p className="b-kpi__label">{t("kpi.tti")}</p>
                <p className="b-kpi__value">
                  {kpis.data.time_to_identify.current_median_hours === null
                    ? common("none")
                    : oneDecimal(kpis.data.time_to_identify.current_median_hours)}{" "}
                  <span className="b-kpi__unit">{t("kpi.hours")}</span>
                </p>
                <p className="b-kpi__delta">
                  <MetricDelta metric={kpis.data.time_to_identify} days={kpis.data.window_days} />
                </p>
              </div>
              <div className="b-kpi b-tile--mint-soft">
                <p className="b-kpi__label">{t("kpi.exposure")}</p>
                <p className="b-kpi__value">
                  {kpis.data.exposure_period.current_median_hours === null
                    ? common("none")
                    : oneDecimal(kpis.data.exposure_period.current_median_hours)}{" "}
                  <span className="b-kpi__unit">{t("kpi.hours")}</span>
                </p>
                <p className="b-kpi__delta">
                  <MetricDelta metric={kpis.data.exposure_period} days={kpis.data.window_days} />
                </p>
              </div>
              <div className="b-kpi b-tile--butter-soft">
                <p className="b-kpi__label">{t("kpi.open")}</p>
                <p className="b-kpi__value">{kpis.data.open_cases}</p>
                <p className="b-kpi__delta">
                  {severityParts.length === 0 ? t("kpi.openNone") : null}
                  {severityParts.map((part, index) => (
                    <span key={part.severity}>
                      {index > 0 ? ", " : ""}
                      <span className={part.severity === "critical" ? "b-bad" : undefined}>
                        {t("kpi.severityCount", {
                          count: part.count,
                          severity: severityLower(part.severity),
                        })}
                      </span>
                    </span>
                  ))}
                  {severityParts.length > 0 ? ". " : " "}
                  {t("kpi.closed", { count: closed })}
                </p>
              </div>
              <div className="b-kpi b-tile--peach-soft">
                <p className="b-kpi__label">{t("kpi.pending")}</p>
                <p className="b-kpi__value">{kpis.data.pending_takedowns}</p>
                <p className="b-kpi__delta">
                  {kpis.data.pending_takedowns === 0
                    ? t("kpi.pendingNone")
                    : t("kpi.pendingSome", { count: kpis.data.pending_takedowns })}{" "}
                  {kpis.data.partner_ack_median_hours === null
                    ? t("kpi.ackNone")
                    : t("kpi.ack", {
                        minutes: Math.round(kpis.data.partner_ack_median_hours * 60),
                      })}
                </p>
              </div>
            </div>

            <Seg
              label={t("chart.measure")}
              className="c-hide-desk"
              wide
              value={measure}
              onChange={setMeasure}
              options={[
                { id: "tti", label: t("chart.ttiSeg") },
                { id: "exposure", label: t("chart.exposureSeg") },
              ]}
            />
            <div className="b-grid b-grid--2">
              <ChartCard measure="tti" metric={kpis.data.time_to_identify} picked={measure === "tti"} />
              <ChartCard
                measure="exposure"
                metric={kpis.data.exposure_period}
                picked={measure === "exposure"}
              />
            </div>

            <div className="b-card b-card--flush">
              <div className="b-spread" style={{ padding: "16px 20px 6px" }}>
                <h2 className="b-h3">{t("latest")}</h2>
                <Link href="/command/cases">{t("viewAll", { count: all.length })}</Link>
              </div>
              <div className="b-tablewrap c-hide-phone">
                <table className="b-table">
                  <thead>
                    <tr>
                      <th scope="col">{cols("ref")}</th>
                      <th scope="col">{cols("title")}</th>
                      <th scope="col">{cols("status")}</th>
                      <th scope="col">{cols("severity")}</th>
                      <th scope="col" className="b-num">
                        {cols("reports")}
                      </th>
                      <th scope="col" className="b-num">
                        {cols("exposure")}
                      </th>
                      <th scope="col">{cols("owner")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {all.slice(0, 4).map((item) => (
                      <tr key={item.id}>
                        <td>
                          <Link href={caseHref(item.ref)}>
                            <Ev>{item.ref}</Ev>
                          </Link>
                        </td>
                        <td>{item.title}</td>
                        <td>
                          <CaseStatusPill status={item.status} />
                        </td>
                        <td>
                          <SeverityPill severity={item.severity} />
                        </td>
                        <td className="b-num">{item.report_count}</td>
                        <td className="b-num">
                          <ExposureCell item={item} />
                        </td>
                        <td className={item.owner_name ? undefined : "b-muted"}>
                          {item.owner_name ?? common("unassigned")}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="b-list c-hide-desk" style={{ padding: "0 16px" }}>
                {all.slice(0, 4).map((item) => (
                  <Link
                    key={item.id}
                    className="b-row"
                    href={caseHref(item.ref)}
                    style={{ alignItems: "flex-start" }}
                  >
                    <div className="b-row__main">
                      <p className="b-row__sub">
                        <Ev>{item.ref}</Ev>
                      </p>
                      <p className="b-row__title">{item.title}</p>
                      <div className="b-row-gap" style={{ marginTop: 6 }}>
                        <CaseStatusPill status={item.status} />
                        <SeverityPill severity={item.severity} />
                      </div>
                      <p className="b-row__sub" style={{ marginTop: 6 }}>
                        {common("reports", { count: item.report_count })} <ExposureCell item={item} />{" "}
                        {item.owner_name
                          ? common("ownerIs", { name: item.owner_name })
                          : common("unassigned")}
                      </p>
                    </div>
                    <ChevronRight
                      className="b-icon b-icon--dir b-muted"
                      style={{ marginTop: 12 }}
                      aria-hidden
                    />
                  </Link>
                ))}
              </div>
            </div>
          </div>
        ) : null}
      </Loaded>
    </div>
  );
}
