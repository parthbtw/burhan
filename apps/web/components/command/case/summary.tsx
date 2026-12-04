"use client";

import { useState } from "react";
import Link from "next/link";
import { CircleAlert, CircleCheck, FileText, Info, Radar, Send, Sparkles } from "lucide-react";
import { Ev } from "@/components/shared/evidence";
import { Pill } from "@/components/shared/status";
import { apiSend, useLive } from "@/lib/client/api";
import type { CaseDetail, EvidencePack, InvestigationDetail } from "@/lib/contracts";
import { caseHref, hasExposure, useAction } from "../bits";
import { percent } from "../format";
import { useT, useWhen } from "../hooks";
import { EvidenceText } from "../text";
import { ExposureClock, IndicatorStatusPill, Modal, useToast } from "../ui";
import { useViewer } from "../viewer";
import { CaseHead, useCase } from "./frame";

type Status = CaseDetail["status"];

// The human decisions a case offers in each status. AI output never appears here.
const MOVES: Record<Status, Status[]> = {
  new: ["triage", "verified", "closed"],
  triage: ["verified", "closed"],
  verified: ["triage"],
  action: ["monitoring"],
  monitoring: ["closed", "action"],
  closed: ["monitoring"],
};

const position = (value: number) => `${Math.min(100, Math.max(0, value)).toFixed(1)}%`;

function ExposureCard() {
  const { t } = useT("case.exposure");
  const { detail, takedowns } = useCase();
  const when = useWhen();
  const sent = takedowns.filter((row) => row.sent_at).length;
  const firstSent = takedowns
    .flatMap((row) => (row.sent_at ? [row.sent_at] : []))
    .sort()[0];

  if (!hasExposure(detail)) {
    return (
      <section className="b-card b-stack" aria-label={t("label")}>
        <div className="b-spread" style={{ alignItems: "flex-start", flexWrap: "wrap" }}>
          <div>
            <p className="b-label">{t("for")}</p>
            <p className="b-timer">{t("notStarted")}</p>
          </div>
          <div>
            <p className="b-label">{t("reports")}</p>
            <p className="b-h2">{detail.report_count}</p>
          </div>
        </div>
        <p className="b-small">{t("notStartedNote")}</p>
      </section>
    );
  }

  const start = new Date(detail.first_live_at).getTime();
  const stopped = Boolean(detail.neutralized_at);
  const end = detail.neutralized_at ? new Date(detail.neutralized_at).getTime() : when.now;
  const span = Math.max(1, end - start);
  const at = (iso: string) => ((new Date(iso).getTime() - start) / span) * 100;
  const identified = at(detail.identified_at);
  const sentAt = firstSent ? at(firstSent) : null;

  return (
    // Blush while the clock runs, mint once it stops (D-31). The words and the clock carry the meaning.
    <section
      className={stopped ? "b-card b-tile--mint-soft b-stack" : "b-card b-tile--blush-soft b-stack"}
      aria-label={t("label")}
    >
      <div className="b-spread" style={{ alignItems: "flex-start", flexWrap: "wrap" }}>
        <div>
          <p className="b-label">{t(stopped ? "forStopped" : "for")}</p>
          <ExposureClock from={detail.first_live_at} until={detail.neutralized_at} />
        </div>
        <div className="b-row-gap" style={{ gap: 24, alignItems: "flex-start" }}>
          <div>
            <p className="b-label">{t("reports")}</p>
            <p className="b-h2">{detail.report_count}</p>
          </div>
          <div>
            <p className="b-label">{t("sent")}</p>
            <p className="b-h2">
              {takedowns.length > 0 ? t("sentOf", { sent, total: takedowns.length }) : 0}
            </p>
          </div>
          <div>
            <p className="b-label">{t("site")}</p>
            <p>
              {stopped ? (
                <Pill tone="ok" icon={CircleCheck}>
                  {t("offline")}
                </Pill>
              ) : (
                <Pill tone="danger" icon={CircleAlert}>
                  {t("live")}
                </Pill>
              )}
            </p>
          </div>
        </div>
      </div>
      {when.now > 0 || stopped ? (
        <div>
          <div
            className="b-expo"
            role="img"
            aria-label={t(stopped ? "barStopped" : "barRunning", {
              live: when.short(detail.first_live_at),
              identified: when.short(detail.identified_at),
            })}
          >
            <div className={stopped ? "b-expo__fill is-stopped" : "b-expo__fill"} style={{ width: "100%" }} />
            {identified > 0 && identified < 100 ? (
              <div className="b-expo__tick" style={{ insetInlineStart: position(identified) }} />
            ) : null}
            {sentAt !== null && sentAt > 0 && sentAt < 100 ? (
              <div className="b-expo__tick" style={{ insetInlineStart: position(sentAt) }} />
            ) : null}
          </div>
          <div className="b-expo__labels" style={{ flexWrap: "wrap", gap: "2px 12px" }}>
            <span>{t("firstLive", { time: when.short(detail.first_live_at) })}</span>
            {identified > 0 ? (
              <span>{t("identified", { time: when.short(detail.identified_at) })}</span>
            ) : null}
            {firstSent ? <span>{t("requestSent", { time: when.short(firstSent) })}</span> : null}
            <span>
              {detail.neutralized_at
                ? t("offlineAt", { time: when.short(detail.neutralized_at) })
                : t("now")}
            </span>
          </div>
        </div>
      ) : null}
      <p className="b-small">{t(stopped ? "stoppedNote" : "runningNote")}</p>
    </section>
  );
}

function IndicatorsCard() {
  const { t } = useT("case.indicators");
  const { detail } = useCase();
  const when = useWhen();
  return (
    <section className="b-card" aria-labelledby="case-indicators">
      <div className="b-card__head" style={{ marginBottom: 6 }}>
        <h2 className="b-h3" id="case-indicators">
          {t("title")}
        </h2>
        <span className="b-small">{t("count", { count: detail.indicators.length })}</span>
      </div>
      <div className="b-list">
        {detail.indicators.map((indicator) => (
          <div key={indicator.id} className="b-row" style={{ minHeight: 44, padding: "8px 0", flexWrap: "wrap" }}>
            <div className="b-row__main">
              <Ev className="b-row__title">{indicator.display_value}</Ev>{" "}
              <span className="b-row__sub">
                {t(indicator.role === "primary" ? "primary" : "related", {
                  type: t(`type.${indicator.type}`),
                })}{" "}
                {indicator.first_seen_at
                  ? t("firstSeen", { when: when.short(indicator.first_seen_at) })
                  : null}
              </span>
            </div>
            <IndicatorStatusPill status={indicator.status} />
          </div>
        ))}
      </div>
    </section>
  );
}

function FactsCard({ readOnly }: { readOnly: boolean }) {
  const { t } = useT("case.facts");
  const { detail, takedowns } = useCase();
  const when = useWhen();
  const verified = [...detail.events].reverse().find((event) => event.to_status === "verified");
  const sent = takedowns.filter((row) => row.sent_at).length;
  return (
    <section className="b-card" aria-labelledby="case-facts">
      <div className="b-card__head">
        <h2 className="b-h3" id="case-facts">
          {t(readOnly ? "titleKey" : "title")}
        </h2>
        <Link href={caseHref(detail.ref, "timeline")}>{t("openTimeline")}</Link>
      </div>
      <dl className="b-kv" style={{ margin: 0 }}>
        {detail.impersonated_entity ? (
          <>
            <dt>{t("impersonates")}</dt>
            <dd>{detail.impersonated_entity.name.en}</dd>
          </>
        ) : null}
        {detail.summary ? (
          <>
            <dt>{t("summary")}</dt>
            <dd>
              <EvidenceText text={detail.summary} />
            </dd>
          </>
        ) : null}
        {detail.first_seen_at ? (
          <>
            <dt>{t("firstSeen")}</dt>
            <dd>{when.long(detail.first_seen_at)}</dd>
          </>
        ) : null}
        {detail.first_live_at ? (
          <>
            <dt>{t("firstLive")}</dt>
            <dd>{when.long(detail.first_live_at)}</dd>
          </>
        ) : null}
        {detail.identified_at ? (
          <>
            <dt>{t("verified")}</dt>
            <dd>
              {verified
                ? t("verifiedBy", { when: when.long(detail.identified_at), name: verified.actor_name })
                : when.long(detail.identified_at)}
            </dd>
          </>
        ) : null}
        <dt>{t("takedowns")}</dt>
        <dd>
          {takedowns.length > 0 ? t("takedownsOf", { sent, total: takedowns.length }) : t("takedownsNone")}
        </dd>
        {detail.neutralized_at ? (
          <>
            <dt>{t("offline")}</dt>
            <dd>{when.long(detail.neutralized_at)}</dd>
          </>
        ) : null}
      </dl>
    </section>
  );
}

function SuggestionWell() {
  const { t } = useT("case.suggestion");
  const verdicts = useT("investigation.verdict").t;
  const { detail } = useCase();
  const investigation = useLive<InvestigationDetail>(
    detail.latest_investigation_id
      ? `/api/command/investigations/${encodeURIComponent(detail.latest_investigation_id)}`
      : null,
  );
  const report = investigation.data?.report ?? null;
  return (
    <section className="b-well b-tile--lavender-soft b-stack" style={{ gap: 8 }} aria-labelledby="case-suggestion">
      <div className="b-spread">
        <h2 className="b-h3" id="case-suggestion">
          {t("title")}
        </h2>
        {report ? (
          <span className="b-ai">
            <Sparkles className="b-icon" style={{ width: 14, height: 14 }} aria-hidden />
            {t("ai")}
          </span>
        ) : null}
      </div>
      {report ? (
        <>
          <p style={{ fontWeight: 500 }}>
            {t("headline", {
              verdict: verdicts(report.verdict_suggestion),
              pct: percent(report.confidence),
            })}
          </p>
          <p>
            <EvidenceText text={report.summary_en} />
          </p>
          <p className="b-small">{t("note")}</p>
        </>
      ) : (
        <>
          <p>{t(investigation.data?.status === "running" ? "running" : "none")}</p>
          <p className="b-small">{t("noteNone")}</p>
        </>
      )}
    </section>
  );
}

function DecisionCard() {
  const { t } = useT("case.decision");
  const statusLabel = useT("status.case").t;
  const { detail, key, refresh } = useCase();
  const when = useWhen();
  const toast = useToast();
  const { busy, run } = useAction();
  const [move, setMove] = useState<Status | null>(null);
  const [note, setNote] = useState("");
  const verified = [...detail.events].reverse().find((event) => event.to_status === "verified");

  async function confirm() {
    if (!move) return;
    const target = move;
    const result = await run("status", () =>
      apiSend<CaseDetail>(`/api/command/cases/${encodeURIComponent(key)}/status`, {
        to_status: target,
        note: note.trim() || undefined,
      }),
    );
    if (result) {
      setMove(null);
      setNote("");
      refresh();
      toast(t("moved", { status: statusLabel(target) }));
    }
  }

  return (
    <section className="b-card b-stack" style={{ gap: 12 }} aria-labelledby="case-decision">
      <div>
        <h2 className="b-h3" id="case-decision">
          {t("title")}
        </h2>
        <p className="b-small" style={{ marginTop: 2 }}>
          {t(`hint.${detail.status}`, { status: statusLabel(detail.status) })}
        </p>
      </div>
      {detail.status === "new" || detail.status === "triage" ? (
        <button className="b-btn b-btn--primary b-btn--block" type="button" onClick={() => setMove("verified")}>
          <CircleCheck className="b-icon" aria-hidden />
          {t("to.verified")}
        </button>
      ) : null}
      {detail.status === "verified" || detail.status === "action" ? (
        <Link className="b-btn b-btn--primary b-btn--block" href={caseHref(detail.ref, "takedowns")}>
          <Send className="b-icon" aria-hidden />
          {t(detail.status === "verified" ? "prepare" : "openTakedowns")}
        </Link>
      ) : null}
      {detail.status === "monitoring" ? (
        <button className="b-btn b-btn--primary b-btn--block" type="button" onClick={() => setMove("closed")}>
          <CircleCheck className="b-icon" aria-hidden />
          {t("to.closed")}
        </button>
      ) : null}
      <Link className="b-btn b-btn--block" href={caseHref(detail.ref, "investigation")}>
        <Radar className="b-icon" aria-hidden />
        {t(detail.latest_investigation_id ? "openInvestigation" : "runInvestigation")}
      </Link>
      <Link className="b-btn b-btn--block" href={caseHref(detail.ref, "evidence")}>
        <FileText className="b-icon" aria-hidden />
        {t("evidence")}
      </Link>
      {MOVES[detail.status]
        .filter(
          (status) =>
            !(status === "verified" && (detail.status === "new" || detail.status === "triage")) &&
            !(status === "closed" && detail.status === "monitoring"),
        )
        .map((status) => (
          <button key={status} className="b-btn b-btn--ghost b-btn--block" type="button" onClick={() => setMove(status)}>
            {t(`to.${status}`)}
          </button>
        ))}
      {verified ? (
        <p className="b-small" style={{ paddingTop: 10, borderTop: "1px solid var(--b-rule)" }}>
          {t("verifiedBy", { name: verified.actor_name, at: when.at(verified.created_at) })}
        </p>
      ) : null}

      <Modal
        open={move !== null}
        onOpenChange={(open) => {
          if (!open) setMove(null);
        }}
        title={move ? t(`confirm.${move}`) : ""}
        description={move ? t(`confirmBody.${move}`) : undefined}
        footer={
          <>
            <button className="b-btn" type="button" onClick={() => setMove(null)}>
              {t("cancel")}
            </button>
            <button className="b-btn b-btn--primary" type="button" disabled={busy !== null} onClick={() => void confirm()}>
              {move ? t(`to.${move}`) : ""}
            </button>
          </>
        }
      >
        <div className="b-field">
          <label htmlFor="case-status-note">{t("noteLabel")}</label>
          <textarea
            className="b-textarea"
            id="case-status-note"
            style={{ minHeight: 84 }}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder={t("notePlaceholder")}
          />
        </div>
      </Modal>
    </section>
  );
}

function PartnersCard() {
  const { t } = useT("case.partners");
  const { takedowns } = useCase();
  return (
    <section className="b-card" aria-labelledby="case-partners">
      <div className="b-card__head" style={{ marginBottom: 6 }}>
        <h2 className="b-h3" id="case-partners">
          {t("title")}
        </h2>
        {takedowns.length > 0 ? (
          <span className="b-small">{t("count", { count: takedowns.length })}</span>
        ) : null}
      </div>
      {takedowns.length === 0 ? (
        <p className="b-muted">{t("none")}</p>
      ) : (
        <div className="b-list">
          {takedowns.map((row) => (
            <div key={row.id} className="b-row" style={{ minHeight: 44, padding: "8px 0" }}>
              <div className="b-row__main">
                <p className="b-row__title">{row.partner.name}</p>
                <p className="b-row__sub">
                  <EvidenceText text={row.summary} />.{" "}
                  {row.partner.sla_hours ? t("sla", { hours: row.partner.sla_hours }) : null}
                </p>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

// Read-only roles see the Evidence Pack and its hash instead of the decision buttons (design C22).
function EvidenceCard() {
  const { t } = useT("case.evidenceCard");
  const { detail, key } = useCase();
  const pack = useLive<EvidencePack>(
    detail.latest_evidence_pack_id ? `/api/command/cases/${encodeURIComponent(key)}/evidence-pack` : null,
  );
  return (
    <section
      className="b-card"
      aria-labelledby="case-evidence-card"
      style={{ display: "flex", flexDirection: "column", gap: 10 }}
    >
      <div className="b-spread">
        <h2 className="b-h3" id="case-evidence-card">
          {t("title")}
        </h2>
        {pack.data ? <Ev>{pack.data.id}</Ev> : null}
      </div>
      {pack.data ? (
        <>
          <div>
            <p className="b-label">{t("sha")}</p>
            <p>
              <Ev>{pack.data.sha256}</Ev>
            </p>
          </div>
          <p className="b-small">{t("proves")}</p>
          <Link className="b-btn b-btn--primary b-btn--block" href={caseHref(detail.ref, "evidence")}>
            <FileText className="b-icon" aria-hidden />
            {t("open")}
          </Link>
        </>
      ) : (
        <p className="b-muted">{t("none")}</p>
      )}
    </section>
  );
}

export function SummaryTab() {
  const { t } = useT("case");
  const { detail } = useCase();
  const { readOnly } = useViewer();
  const when = useWhen();

  let finding;
  const entity = detail.impersonated_entity?.name.en ?? t("finding.anEntity");
  if (detail.status === "closed") {
    finding = t("finding.closed", { count: detail.report_count });
  } else if (detail.neutralized_at && detail.first_live_at) {
    finding = t("finding.offline", {
      span: when.span(new Date(detail.neutralized_at).getTime() - new Date(detail.first_live_at).getTime()),
    });
  } else if (hasExposure(detail)) {
    finding = t("finding.live", { entity, count: detail.report_count });
  } else {
    finding = t("finding.unverified", { count: detail.report_count });
  }

  return (
    <>
      <CaseHead finding={finding} />
      <div className="b-grid b-grid--main" style={{ alignItems: "start" }}>
        <div className="b-stack" style={{ gap: 20, minWidth: 0 }}>
          <ExposureCard />
          <IndicatorsCard />
          {readOnly ? null : <FactsCard readOnly={false} />}
        </div>
        <div className="b-stack" style={{ gap: 20, minWidth: 0 }}>
          {readOnly ? (
            <>
              <div className="b-banner b-banner--info" role="note">
                <Info className="b-icon" aria-hidden />
                <p>{t("readOnlyNote")}</p>
              </div>
              <FactsCard readOnly />
              <EvidenceCard />
            </>
          ) : (
            <>
              <SuggestionWell />
              <DecisionCard />
              <PartnersCard />
            </>
          )}
        </div>
      </div>
    </>
  );
}
