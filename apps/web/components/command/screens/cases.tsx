"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, ChevronRight, OctagonX } from "lucide-react";
import { Ev } from "@/components/shared/evidence";
import { useLive } from "@/lib/client/api";
import type { CaseSummary, Severity, Signal } from "@/lib/contracts";
import { ExposureCell, PageHead, bySeverity, caseHref, hasExposure, isLive } from "../bits";
import { cx, shortDay } from "../format";
import { useT, useWhen } from "../hooks";
import { CaseStatusPill, Empty, LoadError, Loaded, SeverityPill, TableSkeleton } from "../ui";
import { useViewer } from "../viewer";

type Filter = "open" | "verified" | "action" | "monitoring" | "closed";
type Sort = "severity" | "newest" | "reports";

const FILTERS: Filter[] = ["open", "verified", "action", "monitoring", "closed"];
const matches = (item: CaseSummary, filter: Filter) =>
  filter === "open" ? item.status !== "closed" : item.status === filter;

function exposureMs(item: CaseSummary, now: number): number {
  if (!hasExposure(item)) return -1;
  const end = item.neutralized_at ? new Date(item.neutralized_at).getTime() : now;
  return end - new Date(item.first_live_at).getTime();
}

function Sla({ item }: { item: CaseSummary }) {
  const { t } = useT("cases.sla");
  const when = useWhen();
  if (!item.sla_due_at || item.status === "closed" || item.status === "monitoring") {
    return <span className="b-muted">{t("none")}</span>;
  }
  const due = new Date(item.sla_due_at).getTime();
  const key = ["new", "triage", "verified", "action"].includes(item.status) ? item.status : "other";
  return (
    <>
      {t(key, { time: when.short(item.sla_due_at) })}
      <p className={cx("b-small", when.now > due && "b-bad")}>
        {when.now === 0
          ? null
          : when.now > due
            ? t("overdue", { span: when.span(when.now - due) })
            : t("left", { span: when.span(due - when.now) })}
      </p>
    </>
  );
}

function ExposureSub({ item }: { item: CaseSummary }) {
  const { t } = useT("cases");
  const when = useWhen();
  if (!hasExposure(item)) return <p className="b-small">{t("notLive")}</p>;
  return (
    <p className="b-small">
      {item.neutralized_at
        ? t("stoppedAt", { time: when.short(item.neutralized_at) })
        : t("liveSince", { time: when.short(item.first_live_at) })}
    </p>
  );
}

export function CasesScreen({ initialQuery }: { initialQuery: string }) {
  const { t, rich } = useT("cases");
  const cols = useT("cols").t;
  const common = useT("common").t;
  const when = useWhen();
  const { isAnalyst } = useViewer();
  const cases = useLive<{ cases: CaseSummary[] }>("/api/command/cases");
  const [filter, setFilter] = useState<Filter>("open");
  const [query, setQuery] = useState(initialQuery);
  const [severity, setSeverity] = useState<"any" | Severity>("any");
  const [owner, setOwner] = useState("any");
  const [sort, setSort] = useState<Sort>("severity");

  const needle = query.trim().toLowerCase();
  // Domains, sender IDs, and phone numbers live on the signals, so a search looks there too.
  const signals = useLive<{ signals: Signal[] }>(
    isAnalyst && needle ? "/api/command/signals?limit=500" : null,
  );
  const byIndicator = useMemo(() => {
    const refs = new Set<string>();
    if (!needle) return refs;
    for (const signal of signals.data?.signals ?? []) {
      if (!signal.case_ref) continue;
      if (signal.indicators.some((item) => item.display_value.toLowerCase().includes(needle))) {
        refs.add(signal.case_ref);
      }
    }
    return refs;
  }, [signals.data, needle]);

  const all = useMemo(() => cases.data?.cases ?? [], [cases.data]);
  const open = all.filter((item) => item.status !== "closed");
  const live = all.filter(isLive).sort(bySeverity);
  const lead = live[0] ?? [...open].sort(bySeverity)[0];
  const owners = [...new Set(all.flatMap((item) => (item.owner_name ? [item.owner_name] : [])))];

  // A search looks through every case, not only the selected status.
  const shown = all
    .filter((item) => (needle ? true : matches(item, filter)))
    .filter((item) => severity === "any" || item.severity === severity)
    .filter((item) =>
      owner === "any" ? true : owner === "none" ? !item.owner_name : item.owner_name === owner,
    )
    .filter(
      (item) =>
        !needle ||
        item.ref.toLowerCase().includes(needle) ||
        item.title.toLowerCase().includes(needle) ||
        (item.impersonated_entity?.name.en ?? "").toLowerCase().includes(needle) ||
        byIndicator.has(item.ref),
    )
    .sort((a, b) => {
      if (sort === "newest") return b.ref.localeCompare(a.ref);
      if (sort === "reports") return b.report_count - a.report_count;
      return (
        Number(b.status !== "closed") - Number(a.status !== "closed") ||
        bySeverity(a, b) ||
        exposureMs(b, when.now) - exposureMs(a, when.now) ||
        b.ref.localeCompare(a.ref)
      );
    });

  const columns = [
    cols("ref"),
    cols("title"),
    cols("status"),
    cols("severity"),
    cols("reports"),
    cols("exposure"),
    cols("owner"),
    cols("sla"),
  ];
  const closedCount = all.length - open.length;

  const subline = (item: CaseSummary) =>
    item.impersonated_entity
      ? t("rowSub", {
          entity: item.impersonated_entity.name.en,
          date: item.first_seen_at ? shortDay(item.first_seen_at) : common("unknown"),
        })
      : t("rowSubPlain", {
          date: item.first_seen_at ? shortDay(item.first_seen_at) : common("unknown"),
        });

  return (
    <div className="b-page">
      <PageHead
        title={t("title")}
        finding={
          cases.data
            ? live.length > 0
              ? t("findingLive", { open: open.length, live: live.length })
              : t("finding", { open: open.length })
            : null
        }
        actions={
          lead ? (
            <Link className="b-btn b-btn--primary" href={caseHref(lead.ref)}>
              {t(live.length > 0 ? "openLive" : "openLead")}
              <ArrowRight className="b-icon b-icon--dir" aria-hidden />
            </Link>
          ) : null
        }
      />

      <div
        className="b-grid"
        role="group"
        aria-label={t("filterLabel")}
        style={{ gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 12 }}
      >
        {FILTERS.map((id) => (
          <button
            key={id}
            type="button"
            className="b-card c-filter"
            aria-pressed={filter === id && !needle}
            onClick={() => {
              setFilter(id);
              setQuery("");
            }}
          >
            <span className="b-label">{t(`filter.${id}`)}</span>
            <span className="b-kpi__value">
              {cases.data ? all.filter((item) => matches(item, id)).length : common("none")}
            </span>
            <span className="b-small">{t(`filterSub.${id}`)}</span>
          </button>
        ))}
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "flex-end", gap: 12 }}>
        <div className="b-field" style={{ flex: "2 1 260px" }}>
          <label htmlFor="cases-q">{t("search")}</label>
          <input
            className="b-input"
            id="cases-q"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t(isAnalyst ? "searchHint" : "searchHintPlain")}
          />
        </div>
        <div className="b-field" style={{ flex: "1 1 160px" }}>
          <label htmlFor="cases-sev">{cols("severity")}</label>
          <select
            className="b-select"
            id="cases-sev"
            value={severity}
            onChange={(event) => setSeverity(event.target.value as typeof severity)}
          >
            <option value="any">{t("anySeverity")}</option>
            <option value="critical">{common("severity.critical")}</option>
            <option value="high">{common("severity.high")}</option>
            <option value="medium">{common("severity.medium")}</option>
            <option value="low">{common("severity.low")}</option>
          </select>
        </div>
        <div className="b-field" style={{ flex: "1 1 160px" }}>
          <label htmlFor="cases-owner">{cols("owner")}</label>
          <select
            className="b-select"
            id="cases-owner"
            value={owner}
            onChange={(event) => setOwner(event.target.value)}
          >
            <option value="any">{t("anyOwner")}</option>
            {owners.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
            <option value="none">{common("unassigned")}</option>
          </select>
        </div>
        <div className="b-field" style={{ flex: "1 1 160px" }}>
          <label htmlFor="cases-sort">{t("sort")}</label>
          <select
            className="b-select"
            id="cases-sort"
            value={sort}
            onChange={(event) => setSort(event.target.value as Sort)}
          >
            <option value="severity">{t("sortSeverity")}</option>
            <option value="newest">{t("sortNewest")}</option>
            <option value="reports">{t("sortReports")}</option>
          </select>
        </div>
      </div>

      {cases.error ? (
        <LoadError title={t("errorTitle")} message={cases.error.message} onRetry={cases.refresh} />
      ) : (
        <Loaded ready={Boolean(cases.data)} skeleton={<TableSkeleton columns={columns.slice(0, 6)} />}>
          {shown.length === 0 ? (
            <Empty
              title={t(needle ? "noMatchTitle" : "emptyTitle")}
              action={
                needle ? (
                  <button className="b-btn" type="button" onClick={() => setQuery("")}>
                    {t("clearSearch")}
                  </button>
                ) : filter !== "open" ? (
                  <button className="b-btn" type="button" onClick={() => setFilter("open")}>
                    {t("showOpen")}
                  </button>
                ) : null
              }
            >
              {t(needle ? "noMatchBody" : "emptyBody")}
            </Empty>
          ) : (
            <div className="b-card b-card--flush">
              <div className="b-tablewrap c-hide-phone">
                <table className="b-table">
                  <thead>
                    <tr>
                      {columns.map((column, index) => (
                        <th key={column} scope="col" className={index === 4 || index === 5 ? "b-num" : undefined}>
                          {column}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((item) => (
                      <tr key={item.id} className={item.id === lead?.id && isLive(item) ? "is-selected" : undefined}>
                        <td>
                          <Link href={caseHref(item.ref)}>
                            <Ev>{item.ref}</Ev>
                          </Link>
                        </td>
                        <td>
                          <Link href={caseHref(item.ref)} style={{ color: "inherit", fontWeight: 500 }}>
                            {item.title}
                          </Link>
                          <p className="b-small">{subline(item)}</p>
                        </td>
                        <td>
                          <CaseStatusPill status={item.status} />
                        </td>
                        <td>
                          <SeverityPill severity={item.severity} />
                        </td>
                        <td className="b-num">{item.report_count}</td>
                        <td className="b-num">
                          {hasExposure(item) ? <ExposureCell item={item} sub /> : null}
                          <ExposureSub item={item} />
                        </td>
                        <td className={item.owner_name ? undefined : "b-muted"}>
                          {item.owner_name ?? common("unassigned")}
                        </td>
                        <td>
                          <Sla item={item} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="b-list c-hide-desk" style={{ padding: "0 16px" }}>
                {shown.map((item) => (
                  <Link key={item.id} className="b-row" href={caseHref(item.ref)} style={{ alignItems: "flex-start" }}>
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
                        {item.owner_name ? common("ownerIs", { name: item.owner_name }) : common("unassigned")}
                      </p>
                    </div>
                    <ChevronRight className="b-icon b-icon--dir b-muted" style={{ marginTop: 12 }} aria-hidden />
                  </Link>
                ))}
              </div>
              <div
                className="b-spread"
                style={{ padding: "12px 20px", borderTop: "1px solid var(--b-rule)", flexWrap: "wrap" }}
              >
                <span className="b-small">{t("footer", { shown: shown.length, total: all.length })}</span>
                {filter === "closed" ? (
                  <button className="b-btn b-btn--sm" type="button" onClick={() => setFilter("open")}>
                    {t("showOpen")}
                  </button>
                ) : closedCount > 0 ? (
                  <button className="b-btn b-btn--sm" type="button" onClick={() => setFilter("closed")}>
                    {t("showClosed", { count: closedCount })}
                  </button>
                ) : null}
              </div>
            </div>
          )}
        </Loaded>
      )}

      {live[0] ? (
        <div className="b-banner b-banner--danger">
          <OctagonX className="b-icon" aria-hidden />
          <div>
            <p style={{ fontWeight: 500 }}>{rich("liveBanner", { ref: live[0].ref, title: live[0].title })}</p>
            <p className="b-muted">
              {live[0].identified_at
                ? t("liveVerified", {
                    name: live[0].owner_name ?? common("anAnalyst"),
                    at: when.at(live[0].identified_at),
                  })
                : null}{" "}
              {live[0].status === "verified" ? t("liveUnsent") : t("liveSent")}{" "}
              {isAnalyst ? (
                live[0].status === "verified" ? (
                  <Link href={caseHref(live[0].ref, "takedowns")}>{t("prepare")}</Link>
                ) : (
                  <Link href="/command/takedowns">{t("openCenter")}</Link>
                )
              ) : null}
            </p>
          </div>
        </div>
      ) : null}
    </div>
  );
}

