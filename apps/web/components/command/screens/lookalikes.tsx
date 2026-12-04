"use client";

import { Fragment, useState } from "react";
import Link from "next/link";
import { ChevronDown, ChevronRight, Download, Globe, Radar, RefreshCw } from "lucide-react";
import { Ev } from "@/components/shared/evidence";
import { Pill } from "@/components/shared/status";
import { apiSend, useLive } from "@/lib/client/api";
import type { LookalikeDomain, LookalikeScanResponse } from "@/lib/contracts";
import { PageHead, useAction } from "../bits";
import { DAY, cx, downloadFile, percent, shortStamp, toCsv } from "../format";
import { useT, useWhen } from "../hooks";
import { Empty, LoadError, Loaded, RiskPill, TableSkeleton, useToast } from "../ui";

type Risk = LookalikeDomain["risk"];
type Filter = "all" | Risk;
const RISKS: Risk[] = ["critical", "warning", "watch", "unregistered"];
const FIRST_PAGE = 8;

const investigateHref = (domain: string) => `/command/investigate?target=${encodeURIComponent(domain)}`;

function History({ row }: { row: LookalikeDomain }) {
  const { t } = useT("lookalikes");
  return (
    <div className="b-card" style={{ padding: "14px 16px", display: "flex", flexDirection: "column", gap: 10 }}>
      <div className="b-spread" style={{ flexWrap: "wrap" }}>
        <h3 className="b-h3">{t("historyTitle")}</h3>
        <span className="b-small">
          {row.registrar ? t("historyRegistrar", { registrar: row.registrar }) : t("historyNoRegistrar")}
        </span>
      </div>
      {row.status_history.length === 0 ? (
        <p className="b-muted">{t("historyNone")}</p>
      ) : (
        <ol style={{ display: "flex", flexWrap: "wrap", gap: "12px 20px", listStyle: "none", margin: 0, padding: 0 }}>
          {row.status_history.map((entry, index) => (
            <li key={`${entry.at}-${entry.to}`} style={{ flex: "1 1 200px", minWidth: 0, display: "flex", gap: 8 }}>
              {index > 0 ? (
                <ChevronRight className="b-icon b-icon--dir b-muted" style={{ marginTop: 2 }} aria-hidden />
              ) : null}
              <span className="b-row-gap">
                <RiskPill risk={entry.to} />
                <span className="b-small">{shortStamp(entry.at)}</span>
              </span>
            </li>
          ))}
        </ol>
      )}
      {row.page_title ? <p className="b-small">{t("historyPage", { title: row.page_title })}</p> : null}
    </div>
  );
}

export function LookalikesScreen() {
  const { t, rich } = useT("lookalikes");
  const when = useWhen();
  const toast = useToast();
  const { busy, run } = useAction();
  const list = useLive<{ lookalikes: LookalikeDomain[] }>("/api/command/lookalikes");
  const [filter, setFilter] = useState<Filter>("all");
  const [open, setOpen] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  const all = list.data?.lookalikes ?? [];
  const within = (stamp: string | null) =>
    Boolean(stamp) && when.now > 0 && when.now - new Date(stamp ?? 0).getTime() < DAY;
  // A live row is "new" only when its registration is recent: a first live scan lists every
  // long-registered name too, and those are not new registrations.
  const isNew = (row: LookalikeDomain) =>
    row.risk !== "unregistered" && (row.live ? within(row.registered_at) : within(row.first_detected_at));
  const fresh = all.filter(isNew);
  const defensive = all.filter((row) => row.defensive_flag).sort((a, b) => b.similarity - a.similarity);
  const filtered = all.filter((row) => filter === "all" || row.risk === filter);
  const visible = showAll ? filtered : filtered.slice(0, FIRST_PAGE);
  const lastScan = all
    .flatMap((row) => (row.last_checked_at ? [row.last_checked_at] : []))
    .sort()
    .pop();
  const official = all[0]?.official_domain ?? "";
  const technique = (fuzzer: string) => (t.has(`technique.${fuzzer}`) ? t(`technique.${fuzzer}`) : fuzzer);
  const anyLive = all.some((row) => row.live);
  const dataNote = anyLive ? t("mixedNote") : t("simulatedNote");

  async function scan(live: boolean) {
    const result = await run(live ? "live" : "scan", () =>
      apiSend<LookalikeScanResponse>("/api/command/lookalikes/scan", { live }),
    );
    if (!result) return;
    list.refresh();
    const counts = { scanned: result.scanned, changed: result.changed };
    if (result.fallback === "engine_unavailable") toast(t("liveFallbackEngine", counts));
    else if (result.fallback === "live_lookups_off") toast(t("liveFallbackOff", counts));
    else toast(result.simulated ? t("scanned", counts) : t("liveScanned", counts));
  }

  async function simulate() {
    const result = await run("trigger", () =>
      apiSend<{ message: string }>("/api/demo/trigger", { type: "new_lookalike" }),
    );
    if (!result) return;
    list.refresh();
    toast(result.message);
  }

  function exportDefensive() {
    downloadFile(
      "burhan-defensive-list.csv",
      toCsv([
        [t("col.address"), t("col.technique"), t("similarity")],
        ...defensive.map((row) => [row.candidate, technique(row.fuzzer), `${percent(row.similarity)}%`]),
      ]),
      "text/csv",
    );
  }

  const columns = [
    t("col.address"),
    t("col.technique"),
    t("col.registered"),
    t("col.website"),
    t("col.mail"),
    t("col.certificate"),
    t("col.risk"),
    t("col.change"),
  ];
  const yesNo = (value: boolean) => (value ? t("yes") : <span className="b-muted">{t("no")}</span>);

  return (
    <div className="b-page">
      <PageHead
        title={t("title")}
        finding={
          list.data
            ? fresh.length > 0
              ? rich("findingNew", { count: fresh.length, domain: fresh[0].candidate })
              : t("findingNone", { count: all.length })
            : null
        }
        actions={
          <>
            {lastScan ? <span className="b-small">{t("lastScan", { when: when.long(lastScan) })}</span> : null}
            <button className="b-btn" type="button" disabled={busy !== null} onClick={() => void scan(true)}>
              <Globe className="b-icon" aria-hidden />
              {busy === "live" ? t("liveScanning") : t("liveScan")}
            </button>
            <button className="b-btn b-btn--primary" type="button" disabled={busy !== null} onClick={() => void scan(false)}>
              <RefreshCw className="b-icon" aria-hidden />
              {t("scan")}
            </button>
          </>
        }
      />

      {list.error ? (
        <LoadError title={t("errorTitle")} message={list.error.message} onRetry={list.refresh} />
      ) : (
        <Loaded ready={Boolean(list.data)} className="b-stack" style={{ gap: 24 }} skeleton={<TableSkeleton columns={columns} />}>
          <div className="b-stack" style={{ gap: 24 }}>
            <div className="b-grid b-grid--main" style={{ alignItems: "start" }}>
              <div className="b-card b-tile--blush-soft">
                <div className="b-card__head" style={{ flexWrap: "wrap" }}>
                  <h2 className="b-h2">{t("newTitle")}</h2>
                  <span className="b-small">
                    {fresh.length > 0 ? t("newCount", { count: fresh.length }) : t("newWindow")}
                  </span>
                </div>
                {fresh.length === 0 ? (
                  <Empty
                    title={t("newEmptyTitle")}
                    action={
                      <button className="b-btn" type="button" disabled={busy !== null} onClick={() => void simulate()}>
                        {t("simulate")}
                      </button>
                    }
                  >
                    {t("newEmptyBody")}
                  </Empty>
                ) : (
                  <div className="b-stack" style={{ gap: 20 }}>
                    {fresh.map((row) => (
                      <div key={row.id} className="b-grid b-grid--2" style={{ gap: 20 }}>
                        <div className="b-stack" style={{ gap: 12 }}>
                          <div className="b-row-gap" style={{ gap: 10 }}>
                            <Ev>
                              <span style={{ fontSize: 18, fontWeight: 500 }}>{row.candidate}</span>
                            </Ev>
                            <RiskPill risk={row.risk} />
                          </div>
                          <p>
                            {[
                              row.registered_at ? t("factRegistered", { when: when.short(row.registered_at) }) : null,
                              row.has_website ? t("factWebsite") : null,
                              row.has_mx ? t("factMail") : null,
                              row.has_cert ? t("factCert") : null,
                            ]
                              .filter(Boolean)
                              .join(" ")}
                          </p>
                          <div className="b-row-gap c-actions">
                            <Link className="b-btn" href={investigateHref(row.candidate)}>
                              <Radar className="b-icon" aria-hidden />
                              {t("investigate")}
                            </Link>
                          </div>
                          <p className="b-small">{row.live ? t("liveNote") : t("simulatedNote")}</p>
                        </div>
                        <dl className="b-kv b-well" style={{ margin: 0, alignContent: "start" }}>
                          <dt>{t("looksLike")}</dt>
                          <dd>
                            <Ev>{row.official_domain}</Ev>
                          </dd>
                          <dt>{t("col.technique")}</dt>
                          <dd>{technique(row.fuzzer)}</dd>
                          <dt>{t("col.registered")}</dt>
                          <dd>{row.registered_at ? when.long(row.registered_at) : t("no")}</dd>
                          <dt>{t("col.website")}</dt>
                          <dd>{row.has_website ? (row.page_title ? t("liveTitled", { title: row.page_title }) : t("live")) : t("none")}</dd>
                          <dt>{t("col.certificate")}</dt>
                          <dd>{row.has_cert ? t("yes") : t("no")}</dd>
                        </dl>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="b-card b-tile--mint-soft">
                <div className="b-card__head">
                  <h2 className="b-h2">{t("defensiveTitle")}</h2>
                  <button className="b-btn b-btn--sm" type="button" onClick={exportDefensive} disabled={defensive.length === 0}>
                    <Download className="b-icon" aria-hidden />
                    {t("export")}
                  </button>
                </div>
                <p className="b-small">{t("defensiveBody")}</p>
                <div className="b-list" style={{ marginTop: 6 }}>
                  {defensive.slice(0, 6).map((row) => (
                    <div key={row.id} className="b-row" style={{ minHeight: 36, padding: "6px 0" }}>
                      <div className="b-row__main">
                        <Ev>{row.candidate}</Ev>
                      </div>
                      <div className="b-row__end">{t("similar", { pct: percent(row.similarity) })}</div>
                    </div>
                  ))}
                </div>
                {defensive.length > 6 ? (
                  <p className="b-small" style={{ marginTop: 8 }}>
                    {t("defensiveMore", { count: defensive.length - 6 })}
                  </p>
                ) : null}
              </div>
            </div>

            <div className="b-card b-card--flush">
              <div className="b-spread" style={{ padding: "12px 20px", flexWrap: "wrap" }}>
                <div className="b-chips" role="group" aria-label={t("filterLabel")}>
                  {(["all", ...RISKS] as Filter[]).map((id) => (
                    <button
                      key={id}
                      type="button"
                      className={cx("b-chip", filter === id && "is-selected")}
                      aria-pressed={filter === id}
                      onClick={() => {
                        setFilter(id);
                        setShowAll(false);
                      }}
                    >
                      {t(`filter.${id}`)}{" "}
                      <span className="b-small">
                        {id === "all" ? all.length : all.filter((row) => row.risk === id).length}
                      </span>
                    </button>
                  ))}
                </div>
                <span className="b-small">
                  {rich("showing", { shown: visible.length, total: filtered.length, official })}
                </span>
              </div>
              <div className="b-tablewrap">
                <table className="b-table" aria-label={t("tableLabel")}>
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
                    {visible.map((row) => {
                      const expanded = open === row.id;
                      const lastChange = row.status_history[row.status_history.length - 1];
                      return (
                        <Fragment key={row.id}>
                          <tr className={expanded ? "is-selected" : undefined}>
                            <td>
                              <span className="b-row-gap" style={{ flexWrap: "nowrap" }}>
                                <button
                                  className="b-btn b-btn--ghost b-btn--sm"
                                  type="button"
                                  aria-expanded={expanded}
                                  aria-label={t(expanded ? "hideHistory" : "showHistory", { domain: row.candidate })}
                                  style={{ minHeight: 24, padding: "0 3px" }}
                                  onClick={() => setOpen(expanded ? null : row.id)}
                                >
                                  {expanded ? (
                                    <ChevronDown className="b-icon" aria-hidden />
                                  ) : (
                                    <ChevronRight className="b-icon b-icon--dir" aria-hidden />
                                  )}
                                </button>
                                <Ev>{row.candidate}</Ev>
                                {isNew(row) ? <Pill tone="info">{t("newPill")}</Pill> : null}
                              </span>
                              {row.live ? (
                                <span
                                  className="b-row-gap b-small"
                                  style={{ marginTop: 4, paddingInlineStart: 30, minWidth: 220 }}
                                >
                                  <Pill>{t("livePill")}</Pill>
                                  {row.registered ? t("needsReview") : t("liveUnregistered")}
                                </span>
                              ) : null}
                            </td>
                            <td>{technique(row.fuzzer)}</td>
                            <td>
                              {row.registered && row.registered_at ? (
                                shortStamp(row.registered_at).split(",")[0]
                              ) : (
                                <span className="b-muted">{t("no")}</span>
                              )}
                            </td>
                            <td>{row.has_website ? t("live") : <span className="b-muted">{t("none")}</span>}</td>
                            <td>{yesNo(row.has_mx)}</td>
                            <td>{yesNo(row.has_cert)}</td>
                            <td>
                              <RiskPill risk={row.risk} />
                            </td>
                            <td className="c-nowrap">
                              {lastChange ? when.short(lastChange.at) : <span className="b-muted">{t("noChange")}</span>}
                            </td>
                          </tr>
                          {expanded ? (
                            <tr className="is-selected">
                              <td colSpan={8} style={{ paddingTop: 0, borderTop: 0 }}>
                                <History row={row} />
                              </td>
                            </tr>
                          ) : null}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {filtered.length > FIRST_PAGE ? (
                <div className="b-spread" style={{ padding: "12px 20px", borderTop: "1px solid var(--b-rule)" }}>
                  <span className="b-small">{dataNote}</span>
                  <button className="b-btn b-btn--sm" type="button" onClick={() => setShowAll((value) => !value)}>
                    {showAll ? t("showFewer") : t("showAll", { count: filtered.length })}
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        </Loaded>
      )}
    </div>
  );
}
