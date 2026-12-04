"use client";

import { Fragment, useMemo, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { ArrowRight, SlidersHorizontal } from "lucide-react";
import { Ev } from "@/components/shared/evidence";
import { Pill, VerdictPill } from "@/components/shared/status";
import { useLive } from "@/lib/client/api";
import type { FeedbackRecord, Severity, Signal } from "@/lib/contracts";
import { PageHead, caseHref } from "../bits";
import { DAY, MINUTE, clockTime, cx } from "../format";
import { useT, useWhen } from "../hooks";
import { EvidenceText } from "../text";
import { Empty, LoadError, Loaded, SeverityPill, TabLine, TableSkeleton } from "../ui";

type Tab = "all" | "citizen_report" | "lookalike_watch" | "engine_detection" | "seal_alert" | "feedback";

const REPORT_SOURCES = new Set(["citizen_report", "contact_centre"]);
const tabOf = (signal: Signal): Tab =>
  REPORT_SOURCES.has(signal.source)
    ? "citizen_report"
    : signal.source === "threat_feed"
      ? "engine_detection"
      : (signal.source as Tab);

export const riskSeverity = (score: number | null): Severity | null =>
  score === null
    ? null
    : score >= 0.9
      ? "critical"
      : score >= 0.7
        ? "high"
        : score >= 0.4
          ? "medium"
          : "low";

const VISIBLE_PER_CASE = 2;

type Row =
  | { kind: "signal"; signal: Signal }
  | { kind: "group"; caseRef: string; caseId: string; hidden: Signal[]; open: boolean };

// Reports that joined the same case collapse under its two newest ones.
function collapse(signals: Signal[], expanded: Set<string>): Row[] {
  const rows: Row[] = [];
  const seen = new Map<string, number>();
  const groups = new Map<string, Extract<Row, { kind: "group" }>>();
  for (const signal of signals) {
    const grouped = signal.case_id && signal.case_ref && REPORT_SOURCES.has(signal.source);
    if (!grouped || !signal.case_id || !signal.case_ref) {
      rows.push({ kind: "signal", signal });
      continue;
    }
    const count = (seen.get(signal.case_id) ?? 0) + 1;
    seen.set(signal.case_id, count);
    if (count <= VISIBLE_PER_CASE) {
      rows.push({ kind: "signal", signal });
      continue;
    }
    let group = groups.get(signal.case_id);
    if (!group) {
      group = {
        kind: "group",
        caseRef: signal.case_ref,
        caseId: signal.case_id,
        hidden: [],
        open: expanded.has(signal.case_id),
      };
      groups.set(signal.case_id, group);
      rows.push(group);
    }
    group.hidden.push(signal);
    if (group.open) rows.push({ kind: "signal", signal });
  }
  return rows;
}

function SignalRow({ signal, fresh }: { signal: Signal; fresh: boolean }) {
  const { t } = useT("inbox");
  const when = useWhen();
  const severity = riskSeverity(signal.risk_score);
  const domain = signal.indicators.find((item) => item.type === "domain");
  return (
    <tr>
      <td className="c-nowrap">
        {when.short(signal.created_at)} {fresh ? <Pill tone="info">{t("new")}</Pill> : null}
      </td>
      <td className="c-nowrap">{t(`source.${signal.source}`)}</td>
      <td>{signal.channel_type ? t(`channel.${signal.channel_type}`) : t("channel.none")}</td>
      <td dir="auto" lang={signal.language ?? undefined} style={{ minWidth: 220 }}>
        <div className="c-clamp">
          {signal.content_redacted ? (
            <EvidenceText text={signal.content_redacted} />
          ) : (
            <span className="b-muted">{t("noContent")}</span>
          )}
        </div>
      </td>
      <td>
        {signal.indicators.map((item, index) => (
          <Fragment key={item.id}>
            {index > 0 ? <br /> : null}
            <Ev>{item.display_value}</Ev>
          </Fragment>
        ))}
      </td>
      <td>
        {severity ? <SeverityPill severity={severity} /> : <span className="b-small">{t("notScored")}</span>}
      </td>
      <td>
        {signal.case_ref ? (
          <Link href={caseHref(signal.case_ref)}>
            <Ev>{signal.case_ref}</Ev>
          </Link>
        ) : (
          <>
            <span className="b-small">{t("noCase")}</span>{" "}
            {domain ? (
              <Link href={`/command/investigate?target=${encodeURIComponent(domain.display_value)}`}>
                {t("investigate")}
              </Link>
            ) : null}
          </>
        )}
      </td>
    </tr>
  );
}

export function InboxScreen() {
  const { t, rich } = useT("inbox");
  const verdictLabel = useTranslations("status.verdict");
  const when = useWhen();
  const signals = useLive<{ signals: Signal[]; total: number }>("/api/command/signals?limit=500");
  const feedback = useLive<{ feedback: FeedbackRecord[]; total: number }>("/api/command/feedback");
  const [tab, setTab] = useState<Tab>("all");
  const [query, setQuery] = useState("");
  const [risk, setRisk] = useState<"any" | Severity>("any");
  const [language, setLanguage] = useState<"any" | "en" | "ar">("any");
  const [period, setPeriod] = useState<"24h" | "7d" | "all">("24h");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const all = useMemo(() => signals.data?.signals ?? [], [signals.data]);
  const now = when.now;
  const recent = all.filter((row) => now - new Date(row.created_at).getTime() < DAY);

  // The biggest campaign: the case that most citizen reports joined.
  const campaign = useMemo(() => {
    const counts = new Map<string, number>();
    for (const row of all) {
      if (row.case_ref && REPORT_SOURCES.has(row.source)) {
        counts.set(row.case_ref, (counts.get(row.case_ref) ?? 0) + 1);
      }
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1])[0] ?? null;
  }, [all]);
  const newestInCampaign = campaign
    ? all.find((row) => row.case_ref === campaign[0] && REPORT_SOURCES.has(row.source))
    : undefined;

  const inPeriod = all.filter((row) => {
    if (period === "all") return true;
    const age = now - new Date(row.created_at).getTime();
    return age < (period === "24h" ? DAY : 7 * DAY);
  });
  const counts: Record<Tab, number> = {
    all: inPeriod.length,
    citizen_report: inPeriod.filter((row) => tabOf(row) === "citizen_report").length,
    lookalike_watch: inPeriod.filter((row) => tabOf(row) === "lookalike_watch").length,
    engine_detection: inPeriod.filter((row) => tabOf(row) === "engine_detection").length,
    seal_alert: inPeriod.filter((row) => tabOf(row) === "seal_alert").length,
    feedback: feedback.data?.total ?? 0,
  };
  const tabs: Tab[] = ["all", "citizen_report", "lookalike_watch", "engine_detection"];
  if (counts.seal_alert > 0) tabs.push("seal_alert");
  tabs.push("feedback");

  const needle = query.trim().toLowerCase();
  const filtered = inPeriod.filter((row) => {
    if (tab !== "all" && tabOf(row) !== tab) return false;
    if (risk !== "any" && riskSeverity(row.risk_score) !== risk) return false;
    if (language !== "any" && row.language !== language) return false;
    if (!needle) return true;
    return (
      (row.content_redacted ?? "").toLowerCase().includes(needle) ||
      (row.case_ref ?? "").toLowerCase().includes(needle) ||
      row.indicators.some((item) => item.display_value.toLowerCase().includes(needle))
    );
  });
  const rows = collapse(filtered, expanded);
  const columns = [
    t("col.time"),
    t("col.source"),
    t("col.channel"),
    t("col.content"),
    t("col.indicators"),
    t("col.risk"),
    t("col.case"),
  ];

  const toggle = (caseId: string) =>
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(caseId)) next.delete(caseId);
      else next.add(caseId);
      return next;
    });

  return (
    <div className="b-page">
      <PageHead
        title={t("title")}
        finding={
          signals.data
            ? all.length === 0
              ? t("findingEmpty")
              : campaign && campaign[1] > 1
                ? rich("findingCampaign", { count: recent.length, grouped: campaign[1] })
                : t("finding", { count: recent.length })
            : null
        }
        actions={
          campaign && campaign[1] > 1 ? (
            <Link className="b-btn b-btn--primary" href={caseHref(campaign[0])}>
              {t("openCampaign")}
              <ArrowRight className="b-icon b-icon--dir" aria-hidden />
            </Link>
          ) : null
        }
      />

      <TabLine label={t("tabsLabel")} activeKey={tab} role="tablist">
        {tabs.map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={id === tab}
            className={cx("b-tab t-tab", id === tab && "is-active")}
            onClick={() => setTab(id)}
          >
            {t(`tab.${id}`)}
            <span className="b-tab__count">{counts[id]}</span>
          </button>
        ))}
      </TabLine>

      {tab === "feedback" ? (
        feedback.error ? (
          <LoadError message={feedback.error.message} onRetry={feedback.refresh} />
        ) : (
          <Loaded
            ready={Boolean(feedback.data)}
            skeleton={<TableSkeleton columns={[t("col.time"), t("fb.verdict"), t("fb.choice"), t("fb.note")]} />}
          >
            {feedback.data && feedback.data.feedback.length === 0 ? (
              <Empty title={t("fb.emptyTitle")}>{t("fb.emptyBody")}</Empty>
            ) : (
              <div className="b-card b-card--flush">
                <div className="b-tablewrap">
                  <table className="b-table">
                    <thead>
                      <tr>
                        <th scope="col">{t("col.time")}</th>
                        <th scope="col">{t("fb.verdict")}</th>
                        <th scope="col">{t("fb.choice")}</th>
                        <th scope="col">{t("fb.note")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(feedback.data?.feedback ?? []).map((row) => (
                        <tr key={row.id}>
                          <td className="c-nowrap">{when.short(row.created_at)}</td>
                          <td>
                            <VerdictPill verdict={row.verdict} label={verdictLabel(row.verdict)} />
                          </td>
                          <td>{t(`fb.choices.${row.choice}`)}</td>
                          <td>
                            {row.note ?? <span className="b-muted">{t("fb.noNote")}</span>}
                            {row.text ? (
                              <p className="b-small c-clamp" dir="auto">
                                <EvidenceText text={row.text} />
                              </p>
                            ) : null}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="b-spread" style={{ padding: "12px 20px", borderTop: "1px solid var(--b-rule)" }}>
                  <span className="b-small">{t("fb.footer")}</span>
                </div>
              </div>
            )}
          </Loaded>
        )
      ) : (
        <>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "flex-end", gap: 12 }}>
            <div className="b-field" style={{ flex: "2 1 260px" }}>
              <label htmlFor="inbox-q">{t("filter.search")}</label>
              <input
                className="b-input"
                id="inbox-q"
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t("filter.searchHint")}
              />
            </div>
            <div className="b-field" style={{ flex: "1 1 150px" }}>
              <label htmlFor="inbox-source">{t("filter.source")}</label>
              <select
                className="b-select"
                id="inbox-source"
                value={tab}
                onChange={(event) => setTab(event.target.value as Tab)}
              >
                <option value="all">{t("filter.allSources")}</option>
                <option value="citizen_report">{t("source.citizen_report")}</option>
                <option value="lookalike_watch">{t("source.lookalike_watch")}</option>
                <option value="engine_detection">{t("source.engine_detection")}</option>
                <option value="seal_alert">{t("source.seal_alert")}</option>
              </select>
            </div>
            <div className="b-field" style={{ flex: "1 1 150px" }}>
              <label htmlFor="inbox-risk">{t("filter.risk")}</label>
              <select
                className="b-select"
                id="inbox-risk"
                value={risk}
                onChange={(event) => setRisk(event.target.value as typeof risk)}
              >
                <option value="any">{t("filter.anyRisk")}</option>
                <option value="critical">{t("filter.critical")}</option>
                <option value="high">{t("filter.high")}</option>
                <option value="medium">{t("filter.medium")}</option>
                <option value="low">{t("filter.low")}</option>
              </select>
            </div>
            <div className="b-field" style={{ flex: "1 1 150px" }}>
              <label htmlFor="inbox-lang">{t("filter.language")}</label>
              <select
                className="b-select"
                id="inbox-lang"
                value={language}
                onChange={(event) => setLanguage(event.target.value as typeof language)}
              >
                <option value="any">{t("filter.bothLanguages")}</option>
                <option value="en">{t("filter.english")}</option>
                <option value="ar">{t("filter.arabic")}</option>
              </select>
            </div>
            <div className="b-field" style={{ flex: "1 1 150px" }}>
              <label htmlFor="inbox-time">{t("filter.received")}</label>
              <select
                className="b-select"
                id="inbox-time"
                value={period}
                onChange={(event) => setPeriod(event.target.value as typeof period)}
              >
                <option value="24h">{t("filter.last24")}</option>
                <option value="7d">{t("filter.last7")}</option>
                <option value="all">{t("filter.allTime")}</option>
              </select>
            </div>
          </div>

          {signals.error ? (
            <LoadError title={t("errorTitle")} message={signals.error.message} onRetry={signals.refresh} />
          ) : (
            <Loaded ready={Boolean(signals.data)} skeleton={<TableSkeleton columns={columns} />}>
              {all.length === 0 ? (
                <Empty
                  title={t("emptyTitle")}
                  action={
                    <Link className="b-btn" href="/command/demo">
                      <SlidersHorizontal className="b-icon" aria-hidden />
                      {t("emptyAction")}
                    </Link>
                  }
                >
                  {t("emptyBody")}
                </Empty>
              ) : (
                <div className="b-card b-card--flush">
                  <div className="b-tablewrap">
                    <table className="b-table">
                      <thead>
                        <tr>
                          {columns.map((column) => (
                            <th key={column} scope="col">
                              {column}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {rows.length === 0 ? (
                          <tr>
                            <td colSpan={7} className="b-muted">
                              {t("noMatch")}
                            </td>
                          </tr>
                        ) : null}
                        {rows.map((row) =>
                          row.kind === "signal" ? (
                            <SignalRow
                              key={row.signal.id}
                              signal={row.signal}
                              fresh={now - new Date(row.signal.created_at).getTime() < 5 * MINUTE}
                            />
                          ) : (
                            <tr key={`group-${row.caseId}`}>
                              <td className="c-nowrap b-muted">
                                {t("groupSpan", {
                                  from: clockTime(row.hidden[row.hidden.length - 1].created_at),
                                  to: clockTime(row.hidden[0].created_at),
                                })}
                              </td>
                              <td colSpan={4}>
                                <div className="b-row-gap" style={{ gap: 12 }}>
                                  <span style={{ fontWeight: 500 }}>
                                    {t("groupTitle", { count: row.hidden.length })}
                                  </span>
                                  <span className="b-small">
                                    {t("groupBody", {
                                      en: row.hidden.filter((item) => item.language === "en").length,
                                      ar: row.hidden.filter((item) => item.language === "ar").length,
                                    })}
                                  </span>
                                  <button
                                    className="b-btn b-btn--sm"
                                    type="button"
                                    aria-expanded={row.open}
                                    onClick={() => toggle(row.caseId)}
                                  >
                                    {t(row.open ? "hide" : "show")}
                                  </button>
                                </div>
                              </td>
                              <td />
                              <td>
                                <Link href={caseHref(row.caseRef)}>
                                  <Ev>{row.caseRef}</Ev>
                                </Link>
                              </td>
                            </tr>
                          ),
                        )}
                      </tbody>
                    </table>
                  </div>
                  <div
                    className="b-spread"
                    style={{ padding: "12px 20px", borderTop: "1px solid var(--b-rule)", flexWrap: "wrap" }}
                  >
                    <span className="b-small">
                      {t("footer", { shown: filtered.length, total: signals.data?.total ?? 0, recent: recent.length })}
                    </span>
                    <span className="b-small">{t("footerPrivacy")}</span>
                  </div>
                </div>
              )}
            </Loaded>
          )}

          <div className="b-well">
            <p style={{ fontWeight: 500 }}>{t("howTitle")}</p>
            <p className="b-muted">
              {t("howBody")}{" "}
              {campaign && newestInCampaign
                ? rich("howNewest", {
                    time: when.short(newestInCampaign.created_at),
                    ref: campaign[0],
                  })
                : null}{" "}
              {t("howHuman")}
            </p>
          </div>
        </>
      )}
    </div>
  );
}
