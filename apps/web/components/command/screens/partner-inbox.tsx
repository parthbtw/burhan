"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, ChevronRight, Info } from "lucide-react";
import { Ev } from "@/components/shared/evidence";
import { useLive } from "@/lib/client/api";
import type { TakedownRequest } from "@/lib/contracts";
import { PageHead } from "../bits";
import { clockTime, cx } from "../format";
import { useT, useWhen } from "../hooks";
import { Empty, LoadError, Loaded, SeverityPill, TableSkeleton, TakedownStatusPill } from "../ui";
import { useViewer } from "../viewer";

const OPEN = new Set(["sent", "received", "in_progress", "need_info"]);
export const requestHref = (id: string) => `/command/partner/requests/${encodeURIComponent(id)}`;

export function PartnerInboxScreen({ initialQuery }: { initialQuery: string }) {
  const { t } = useT("partner");
  const { viewer } = useViewer();
  const when = useWhen();
  const list = useLive<{ requests: TakedownRequest[] }>("/api/partner/requests");
  const [filter, setFilter] = useState<"waiting" | "answered">("waiting");

  const needle = initialQuery.trim().toLowerCase();
  const all = (list.data?.requests ?? []).filter(
    (row) =>
      !needle ||
      row.summary.toLowerCase().includes(needle) ||
      row.targets.some((target) => target.display_value.toLowerCase().includes(needle)),
  );
  const waiting = all.filter((row) => OPEN.has(row.status));
  const answered = all.filter((row) => !OPEN.has(row.status));
  const shown = filter === "waiting" ? waiting : answered;
  const first = waiting[0];
  const name = viewer.partner_name ?? viewer.display_name;
  const sla = all[0]?.partner.sla_hours ?? null;
  const columns = [
    t("col.request"),
    t("col.target"),
    t("col.from"),
    t("col.urgency"),
    t("col.status"),
    t("col.sent"),
    t("col.deadline"),
    t("col.open"),
  ];

  return (
    <div className="b-page">
      <PageHead
        title={t("title")}
        finding={
          list.data
            ? first && first.payload.response_deadline
              ? t("findingWaiting", {
                  count: waiting.length,
                  entity: first.payload.requesting_entity,
                  time: when.short(first.payload.response_deadline),
                })
              : t("findingNone", { count: answered.length })
            : null
        }
        actions={
          first ? (
            <Link className="b-btn b-btn--primary" href={requestHref(first.id)}>
              {t("openFirst")}
              <ArrowRight className="b-icon b-icon--dir" aria-hidden />
            </Link>
          ) : null
        }
      />

      {list.error ? (
        <LoadError title={t("errorTitle")} message={list.error.message} onRetry={list.refresh} />
      ) : (
        <Loaded ready={Boolean(list.data)} skeleton={<TableSkeleton columns={columns.slice(0, 7)} rows={2} />}>
          <div className="b-card b-card--flush" style={{ paddingBottom: 6 }}>
            <div className="b-spread" style={{ padding: "12px 20px", flexWrap: "wrap" }}>
              <div className="b-chips" role="group" aria-label={t("filterLabel")}>
                {(["waiting", "answered"] as const).map((id) => (
                  <button
                    key={id}
                    type="button"
                    className={cx("b-chip", filter === id && "is-selected")}
                    aria-pressed={filter === id}
                    onClick={() => setFilter(id)}
                  >
                    {t(`filter.${id}`)}{" "}
                    <span className="b-small">{id === "waiting" ? waiting.length : answered.length}</span>
                  </button>
                ))}
              </div>
              <span className="b-small">
                {when.now > 0 ? t("asOf", { time: clockTime(when.now) }) : null}{" "}
                {sla ? t("sla", { hours: sla }) : null}
              </span>
            </div>
            {shown.length === 0 ? (
              <div style={{ padding: "0 20px 14px" }}>
                <Empty title={t(filter === "waiting" ? "emptyWaitingTitle" : "emptyAnsweredTitle")}>
                  {t(filter === "waiting" ? "emptyWaitingBody" : "emptyAnsweredBody")}
                </Empty>
              </div>
            ) : (
              <>
                <div className="b-tablewrap c-hide-phone">
                  <table className="b-table" aria-label={t("tableLabel", { name })}>
                    <thead>
                      <tr>
                        {columns.map((column, index) => (
                          <th key={column} scope="col">
                            {index === columns.length - 1 ? <span className="c-sr">{column}</span> : column}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {shown.map((row) => {
                        const deadline = row.payload.response_deadline;
                        return (
                          <tr key={row.id}>
                            <td>
                              <Link href={requestHref(row.id)}>{t(`type.${row.request_type}`)}</Link>
                            </td>
                            <td>
                              <div className="b-stack" style={{ gap: 0 }}>
                                {(row.targets.length > 0 ? row.targets : [row.indicator]).map((target) => (
                                  <Ev key={target.id}>{target.display_value}</Ev>
                                ))}
                              </div>
                            </td>
                            <td>
                              {row.payload.requesting_entity}
                              {row.approved_by ? (
                                <div className="b-source">{t("sentBy", { name: row.approved_by })}</div>
                              ) : null}
                            </td>
                            <td>
                              <SeverityPill severity={row.payload.urgency} />
                            </td>
                            <td>
                              <TakedownStatusPill status={row.status} />
                            </td>
                            <td className="c-nowrap">{row.sent_at ? when.short(row.sent_at) : null}</td>
                            <td className="c-nowrap">
                              {deadline ? when.short(deadline) : null}
                              {deadline && OPEN.has(row.status) && when.now > 0 ? (
                                <div className="b-source">
                                  {new Date(deadline).getTime() > when.now
                                    ? t("left", { span: when.span(new Date(deadline).getTime() - when.now) })
                                    : t("overdue")}
                                </div>
                              ) : null}
                            </td>
                            <td className="b-num">
                              <Link className="b-btn b-btn--sm" href={requestHref(row.id)}>
                                {t("open")}
                                <ChevronRight className="b-icon b-icon--dir" aria-hidden />
                              </Link>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <div className="b-list c-hide-desk" style={{ padding: "0 16px" }}>
                  {shown.map((row) => (
                    <Link key={row.id} className="b-row" href={requestHref(row.id)} style={{ alignItems: "flex-start" }}>
                      <div className="b-row__main">
                        <p className="b-row__title">{t(`type.${row.request_type}`)}</p>
                        <p className="b-row__sub">
                          <Ev>{row.indicator.display_value}</Ev>
                        </p>
                        <div className="b-row-gap" style={{ marginTop: 6 }}>
                          <SeverityPill severity={row.payload.urgency} />
                          <TakedownStatusPill status={row.status} />
                        </div>
                        {row.payload.response_deadline ? (
                          <p className="b-row__sub" style={{ marginTop: 6 }}>
                            {t("replyBy", { time: when.short(row.payload.response_deadline) })}
                          </p>
                        ) : null}
                      </div>
                      <ChevronRight className="b-icon b-icon--dir b-muted" style={{ marginTop: 12 }} aria-hidden />
                    </Link>
                  ))}
                </div>
              </>
            )}
          </div>
        </Loaded>
      )}

      <div className="b-banner b-banner--info" role="note">
        <Info className="b-icon" aria-hidden />
        <p>{t("scopeNote", { name })}</p>
      </div>

      <section className="b-card" aria-labelledby="partner-how">
        <div className="b-card__head" style={{ flexWrap: "wrap" }}>
          <h2 className="b-h3" id="partner-how">
            {t("howTitle")}
          </h2>
          <span className="b-small">{t("howMeta")}</span>
        </div>
        <ol className="b-grid b-grid--3" style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {(["one", "two", "three"] as const).map((step) => (
            <li key={step} style={{ minWidth: 0 }}>
              <p className="b-row__title">{t(`how.${step}.title`)}</p>
              <p className="b-muted">{t(`how.${step}.body`)}</p>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
