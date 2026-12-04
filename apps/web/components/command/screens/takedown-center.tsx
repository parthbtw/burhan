"use client";

import { Fragment, useState } from "react";
import Link from "next/link";
import { ChevronRight, CircleCheck, CircleDashed, Download, Send } from "lucide-react";
import { Ev } from "@/components/shared/evidence";
import { Pill } from "@/components/shared/status";
import { useLive } from "@/lib/client/api";
import type { KpisResponse, TakedownRequest } from "@/lib/contracts";
import { PageHead, caseHref } from "../bits";
import { DAY, MINUTE, clockTime, cx, downloadFile, toCsv } from "../format";
import { useT, useWhen } from "../hooks";
import { EvidenceText } from "../text";
import { Empty, LoadError, Loaded, TableSkeleton, TakedownStatusPill } from "../ui";

type Filter = "all" | "draft" | "waiting" | "received" | "done" | "cant";

const GROUP: Record<string, Filter> = {
  draft: "draft",
  pending_approval: "draft",
  sent: "waiting",
  received: "received",
  in_progress: "received",
  need_info: "received",
  escalated: "waiting",
  action_taken: "done",
  resolved: "done",
  cant_act: "cant",
};
const FILTERS: Filter[] = ["all", "waiting", "received", "done", "cant", "draft"];
const OPEN = new Set(["sent", "received", "in_progress", "need_info", "escalated"]);

function TargetStack({ row }: { row: TakedownRequest }) {
  const targets = row.targets.length > 0 ? row.targets : [row.indicator];
  return (
    <div className="b-stack" style={{ gap: 0 }}>
      {targets.map((target) => (
        <Ev key={target.id}>{target.display_value}</Ev>
      ))}
    </div>
  );
}

function Progress({ row }: { row: TakedownRequest }) {
  const { t, rich } = useT("center");
  const when = useWhen();
  const minutes = (from: string, to: string) =>
    Math.max(0, Math.round((new Date(to).getTime() - new Date(from).getTime()) / MINUTE));
  const done = (label: string, detail: string, first = false) => (
    <li className="b-row-gap" style={{ flex: "1 1 200px", minWidth: 0 }}>
      {first ? null : <ChevronRight className="b-icon b-icon--dir b-muted" aria-hidden />}
      <Pill tone="info" icon={first ? Send : CircleCheck}>
        {label}
      </Pill>
      <span className="b-small">{detail}</span>
    </li>
  );
  const waiting = (label: string, detail: string) => (
    <li className="b-row-gap" style={{ flex: "1 1 200px", minWidth: 0 }}>
      <ChevronRight className="b-icon b-icon--dir b-muted" aria-hidden />
      <Pill tone="plain" icon={CircleDashed}>
        {label}
      </Pill>
      <span className="b-small">{detail}</span>
    </li>
  );
  return (
    <div className="b-card" style={{ padding: "14px 16px", display: "flex", flexDirection: "column", gap: 10 }}>
      <div className="b-spread" style={{ flexWrap: "wrap" }}>
        <h2 className="b-h3">{t("progressTitle")}</h2>
        <span className="b-small">
          {row.evidence_pack_id
            ? rich("sentWith", {
                pack: row.evidence_pack_id,
                link: (chunks) => <Link href={caseHref(row.case_ref, "evidence")}>{chunks}</Link>,
              })
            : null}{" "}
          <Link href={caseHref(row.case_ref, "takedowns")}>{t("openRequest")}</Link>
        </span>
      </div>
      <ol style={{ display: "flex", flexWrap: "wrap", gap: "8px 16px", listStyle: "none", margin: 0, padding: 0 }}>
        {row.sent_at
          ? done(
              t("step.sent"),
              t("sentBy", { time: when.short(row.sent_at), name: row.approved_by ?? t("anAnalyst") }),
              true,
            )
          : waiting(t("step.sent"), t("notSent"))}
        {row.sent_at && row.acknowledged_at
          ? done(
              t("step.received"),
              t("after", { time: when.short(row.acknowledged_at), minutes: minutes(row.sent_at, row.acknowledged_at) }),
            )
          : waiting(t("step.received"), t("waitingPartner"))}
        {row.actioned_at
          ? done(t("step.action"), when.short(row.actioned_at))
          : waiting(
              t("step.action"),
              row.status === "cant_act"
                ? t("cantAct")
                : row.payload.response_deadline && row.sent_at
                  ? t("dueBy", { time: when.short(row.payload.response_deadline) })
                  : t("afterSending"),
            )}
        {row.verified_offline_at
          ? done(t("step.resolved"), t("recheck", { time: when.short(row.verified_offline_at) }))
          : waiting(t("step.resolved"), t("afterRecheck"))}
      </ol>
      {row.reason ? <p className="b-small">{t("reason", { reason: row.reason })}</p> : null}
      <p className="b-small">{row.payload.legal_basis}</p>
    </div>
  );
}

export function TakedownCenterScreen() {
  const { t, rich } = useT("center");
  const when = useWhen();
  const list = useLive<{ requests: TakedownRequest[] }>("/api/command/takedowns");
  const kpis = useLive<KpisResponse>("/api/command/kpis");
  const [filter, setFilter] = useState<Filter>("all");
  const [openId, setOpenId] = useState<string | null | undefined>(undefined);

  const all = list.data?.requests ?? [];
  const open = all.filter((row) => OPEN.has(row.status));
  const recent = all.filter((row) => row.sent_at && when.now - new Date(row.sent_at).getTime() < DAY);
  const acknowledged = recent.filter((row) => row.acknowledged_at);
  const latest = recent[0];
  const shown = all.filter((row) => filter === "all" || GROUP[row.status] === filter);
  const expandedId = openId === undefined ? (open[0]?.id ?? null) : openId;
  const columns = [
    t("col.partner"),
    t("col.target"),
    t("col.request"),
    t("col.case"),
    t("col.status"),
    t("col.sent"),
    t("col.waiting"),
    t("col.deadline"),
  ];

  const waited = (row: TakedownRequest) => {
    if (!row.sent_at) return null;
    const end = row.actioned_at ?? (OPEN.has(row.status) ? null : row.acknowledged_at);
    return when.span((end ? new Date(end).getTime() : when.now) - new Date(row.sent_at).getTime());
  };

  function exportList() {
    downloadFile(
      "burhan-takedowns.csv",
      toCsv([
        columns.slice(0, 6),
        ...all.map((row) => [
          row.partner.name,
          (row.targets.length > 0 ? row.targets : [row.indicator]).map((item) => item.display_value).join(" "),
          row.summary,
          row.case_ref,
          row.status,
          row.sent_at ?? "",
        ]),
      ]),
      "text/csv",
    );
  }

  let finding = null;
  if (list.data) {
    if (all.length === 0) finding = t("findingEmpty");
    else if (open.length === 0) finding = t("findingClear", { total: all.length });
    else {
      finding = t("findingOpen", {
        open: open.length,
        acknowledged: open.filter((row) => row.acknowledged_at).length,
      });
    }
  }

  return (
    <div className="b-page">
      <PageHead
        title={t("title")}
        finding={finding}
        actions={
          <button className="b-btn" type="button" onClick={exportList} disabled={all.length === 0}>
            <Download className="b-icon" aria-hidden />
            {t("export")}
          </button>
        }
      />

      {list.error ? (
        <LoadError title={t("errorTitle")} message={list.error.message} onRetry={list.refresh} />
      ) : (
        <Loaded ready={Boolean(list.data)} className="b-stack" style={{ gap: 24 }} skeleton={<TableSkeleton columns={columns} />}>
          <div className="b-stack" style={{ gap: 24 }}>
            <div className="b-kpis c-kpis-3">
              <div className="b-kpi">
                <p className="b-kpi__label">{t("kpi.sent")}</p>
                <p className="b-kpi__value">{recent.length}</p>
                <p className="b-kpi__delta">
                  {latest?.sent_at
                    ? rich("kpi.sentSub", { time: when.short(latest.sent_at), ref: latest.case_ref })
                    : t("kpi.sentNone")}
                </p>
              </div>
              <div className="b-kpi">
                <p className="b-kpi__label">{t("kpi.ack")}</p>
                <p className="b-kpi__value">
                  {acknowledged.length} <span className="b-kpi__unit">{t("kpi.of", { total: recent.length })}</span>
                </p>
                <p className="b-kpi__delta">
                  {acknowledged[0]
                    ? t("kpi.ackSub", { names: [...new Set(acknowledged.map((row) => row.partner.name))].join(", ") })
                    : t("kpi.ackNone")}
                </p>
              </div>
              <div className="b-kpi">
                <p className="b-kpi__label">{t("kpi.median")}</p>
                <p className="b-kpi__value">
                  {kpis.data?.partner_ack_median_hours === null || kpis.data === null
                    ? t("kpi.none")
                    : Math.round((kpis.data.partner_ack_median_hours ?? 0) * 60)}{" "}
                  <span className="b-kpi__unit">{t("kpi.min")}</span>
                </p>
                <p className="b-kpi__delta">{t("kpi.medianSub")}</p>
              </div>
            </div>

            {all.length === 0 ? (
              <Empty
                title={t("emptyTitle")}
                action={
                  <Link className="b-btn" href="/command/cases">
                    {t("emptyAction")}
                  </Link>
                }
              >
                {t("emptyBody")}
              </Empty>
            ) : (
              <div className="b-card b-card--flush" style={{ paddingBottom: 6 }}>
                <div className="b-spread" style={{ padding: "12px 20px", flexWrap: "wrap" }}>
                  <div className="b-chips" role="group" aria-label={t("filterLabel")}>
                    {FILTERS.map((id) => {
                      const count = id === "all" ? all.length : all.filter((row) => GROUP[row.status] === id).length;
                      if (id === "draft" && count === 0) return null;
                      return (
                        <button
                          key={id}
                          type="button"
                          className={cx("b-chip", filter === id && "is-selected")}
                          aria-pressed={filter === id}
                          onClick={() => setFilter(id)}
                        >
                          {t(`filter.${id}`)} <span className="b-small">{count}</span>
                        </button>
                      );
                    })}
                  </div>
                  <span className="b-small">
                    {when.now > 0 ? t("asOf", { time: clockTime(when.now) }) : null} {t("simulated")}
                  </span>
                </div>
                <div className="b-tablewrap">
                  <table className="b-table" aria-label={t("tableLabel")}>
                    <thead>
                      <tr>
                        {columns.map((column, index) => (
                          <th key={column} scope="col" className={index === 6 ? "b-num" : undefined}>
                            {column}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {shown.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="b-muted">
                            {t("noMatch")}
                          </td>
                        </tr>
                      ) : null}
                      {shown.map((row) => {
                        const expanded = expandedId === row.id;
                        const deadline = row.payload.response_deadline;
                        return (
                          <Fragment key={row.id}>
                            <tr className={cx("c-pick", expanded && "is-selected")}>
                              <td>
                                <button
                                  className="c-linkbtn"
                                  type="button"
                                  aria-expanded={expanded}
                                  style={{ color: "inherit", fontWeight: 500, textAlign: "start" }}
                                  onClick={() => setOpenId(expanded ? null : row.id)}
                                >
                                  {row.partner.name}
                                </button>
                              </td>
                              <td>
                                <TargetStack row={row} />
                              </td>
                              <td>
                                <EvidenceText text={row.summary} />
                              </td>
                              <td>
                                <Link href={caseHref(row.case_ref)}>
                                  <Ev>{row.case_ref}</Ev>
                                </Link>
                              </td>
                              <td>
                                <TakedownStatusPill status={row.status} />
                                {row.acknowledged_at && OPEN.has(row.status) ? (
                                  <div className="b-source">{t("at", { time: when.short(row.acknowledged_at) })}</div>
                                ) : null}
                              </td>
                              <td className="c-nowrap">
                                {row.sent_at ? when.short(row.sent_at) : <span className="b-muted">{t("notSent")}</span>}
                              </td>
                              <td className="b-num c-nowrap">{waited(row) ?? ""}</td>
                              <td className="c-nowrap">
                                {row.sent_at && deadline ? (
                                  <>
                                    {when.short(deadline)}
                                    {OPEN.has(row.status) && when.now > 0 ? (
                                      <div className="b-source">
                                        {new Date(deadline).getTime() > when.now
                                          ? t("left", { span: when.span(new Date(deadline).getTime() - when.now) })
                                          : t("overdue")}
                                      </div>
                                    ) : null}
                                  </>
                                ) : (
                                  <span className="b-muted">{t("afterSendingHours", { hours: row.partner.sla_hours ?? 24 })}</span>
                                )}
                              </td>
                            </tr>
                            {expanded ? (
                              <tr className="is-selected">
                                <td colSpan={8} style={{ paddingTop: 0, borderTop: 0 }}>
                                  <Progress row={row} />
                                </td>
                              </tr>
                            ) : null}
                          </Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <div className="b-spread" style={{ flexWrap: "wrap" }}>
              <span className="b-muted">{t("escalation")}</span>
              <Pill tone="plain">{t("p1")}</Pill>
            </div>
          </div>
        </Loaded>
      )}
    </div>
  );
}
