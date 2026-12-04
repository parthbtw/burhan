"use client";

import { Fragment, useState } from "react";
import Link from "next/link";
import { Info, Send } from "lucide-react";
import { Ev } from "@/components/shared/evidence";
import { apiSend } from "@/lib/client/api";
import type { CaseSummary, TakedownRequest } from "@/lib/contracts";
import { caseHref, useAction } from "../bits";
import { personaLabel, type Role } from "../roles";
import { useT, useWhen } from "../hooks";
import { EvidenceText } from "../text";
import { Empty, Modal, SeverityPill, TakedownStatusPill, useToast } from "../ui";
import { useViewer } from "../viewer";
import { CaseHead, MiniClock, useCase } from "./frame";

const isDraft = (row: TakedownRequest) => row.status === "draft" || row.status === "pending_approval";

export function Targets({ row }: { row: TakedownRequest }) {
  const targets = row.targets.length > 0 ? row.targets : [row.indicator];
  return (
    <>
      {targets.map((target, index) => (
        <Fragment key={target.id}>
          {index > 0 ? ", " : null}
          <Ev>{target.display_value}</Ev>
        </Fragment>
      ))}
    </>
  );
}

// What the partner will read, with the exact legal basis line.
export function RequestPayload({ row, caseRef }: { row: TakedownRequest; caseRef?: string }) {
  const { t } = useT("takedowns.payload");
  const when = useWhen();
  return (
    <div className="b-grid b-grid--main" style={{ gap: 28 }}>
      <div style={{ minWidth: 0 }}>
        <dl className="b-kv" style={{ margin: 0 }}>
          <dt>{t("entity")}</dt>
          <dd>{row.payload.requesting_entity}</dd>
          <dt>{t("request")}</dt>
          <dd>
            <EvidenceText text={row.summary} />
            {row.targets.length > 1 ? (
              <>
                : <Targets row={row} />
              </>
            ) : null}
          </dd>
          <dt>{t("pack")}</dt>
          <dd>
            {row.evidence_pack_id ? (
              caseRef ? (
                <Link href={caseHref(caseRef, "evidence")}>
                  <Ev>{row.evidence_pack_id}</Ev>
                </Link>
              ) : (
                <Ev>{row.evidence_pack_id}</Ev>
              )
            ) : (
              <span className="b-muted">{t("noPack")}</span>
            )}
            {row.payload.evidence_pack_sha256 ? (
              <>
                <br />
                <Ev className="b-muted">{row.payload.evidence_pack_sha256}</Ev>
              </>
            ) : null}
          </dd>
          <dt>{t("urgency")}</dt>
          <dd>
            <SeverityPill severity={row.payload.urgency} />
          </dd>
          <dt>{t("deadline")}</dt>
          <dd>
            {row.sent_at && row.payload.response_deadline
              ? t("deadlineAt", { when: when.long(row.payload.response_deadline) })
              : t("deadlineAfter", { hours: row.partner.sla_hours ?? 24 })}
          </dd>
          <dt>{t("contact")}</dt>
          <dd>{row.payload.contact}</dd>
          {row.reason ? (
            <>
              <dt>{t("reason")}</dt>
              <dd>{row.reason}</dd>
            </>
          ) : null}
        </dl>
        <p style={{ marginTop: 12, paddingTop: 12, borderTop: "1px solid var(--b-rule)" }}>
          {row.payload.legal_basis}
        </p>
      </div>
      <div className="b-well" style={{ minWidth: 0 }}>
        <h3 className="b-h3">{t("why")}</h3>
        <ol
          style={{
            margin: "8px 0 0",
            paddingInlineStart: 18,
            display: "flex",
            flexDirection: "column",
            gap: 8,
          }}
        >
          {row.payload.why_fake.map((reason) => (
            <li key={reason}>
              <EvidenceText text={reason} />
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

export function TakedownsTab() {
  const { t, rich } = useT("takedowns");
  const { detail, takedowns, key, refresh } = useCase();
  const { isAnalyst, viewer } = useViewer();
  const when = useWhen();
  const toast = useToast();
  const { busy, run } = useAction();
  const [pickedId, setPickedId] = useState<string | null>(null);
  // "all" confirms every draft; an id confirms that one request.
  const [confirm, setConfirm] = useState<string | null>(null);

  const base = `/api/command/cases/${encodeURIComponent(key)}/takedowns`;
  const drafts = takedowns.filter(isDraft);
  const sent = takedowns.filter((row) => row.sent_at);
  const resolved = takedowns.filter((row) => row.status === "resolved" || row.status === "action_taken");
  const picked = takedowns.find((row) => row.id === pickedId) ?? takedowns[0];
  const toSend = confirm === "all" ? drafts : drafts.filter((row) => row.id === confirm);
  const canSend = Boolean(detail.identified_at);
  const packId = takedowns.find((row) => row.evidence_pack_id)?.evidence_pack_id ?? null;
  const you = personaLabel({ ...viewer, role: viewer.role as Role });

  async function prepare() {
    const result = await run("draft", () => apiSend<{ requests: TakedownRequest[] }>(base));
    if (!result) return;
    refresh();
    toast(t("drafted", { count: result.requests.filter(isDraft).length }));
  }

  async function send() {
    const count = toSend.length;
    const path =
      confirm === "all"
        ? `${base}/send-all`
        : `/api/command/takedowns/${encodeURIComponent(confirm ?? "")}/send`;
    const result = await run("send", () =>
      apiSend<{ requests: TakedownRequest[]; case: CaseSummary }>(path),
    );
    if (!result) return;
    setConfirm(null);
    refresh();
    toast(t("sentToast", { count }));
  }

  let finding;
  if (takedowns.length === 0) finding = t("findingNone");
  else if (sent.length === 0) finding = t("findingDrafts", { count: drafts.length });
  else if (resolved.length > 0) {
    finding = t("findingResolved", {
      sent: sent.length,
      total: takedowns.length,
      resolved: resolved.length,
    });
  } else finding = t("findingSent", { sent: sent.length, total: takedowns.length });

  return (
    <>
      <CaseHead
        finding={finding}
        actions={
          <>
            <MiniClock />
            {isAnalyst && drafts.length > 0 ? (
              <button
                className="b-btn b-btn--primary"
                type="button"
                disabled={!canSend || busy !== null}
                onClick={() => setConfirm("all")}
              >
                <Send className="b-icon" aria-hidden />
                {t("approveAll")}
              </button>
            ) : isAnalyst && takedowns.length === 0 ? (
              <button
                className="b-btn b-btn--primary"
                type="button"
                disabled={busy !== null}
                onClick={() => void prepare()}
              >
                <Send className="b-icon" aria-hidden />
                {t("prepare")}
              </button>
            ) : isAnalyst ? (
              <Link className="b-btn b-btn--primary" href="/command/takedowns">
                {t("openCenter")}
              </Link>
            ) : null}
          </>
        }
      />

      <div className="b-banner b-banner--info">
        <Info className="b-icon" aria-hidden />
        <span>{t("simulated")}</span>
      </div>

      {takedowns.length === 0 ? (
        <Empty
          title={t("emptyTitle")}
          action={
            isAnalyst ? (
              <button
                className="b-btn"
                type="button"
                disabled={busy !== null}
                onClick={() => void prepare()}
              >
                {t("prepare")}
              </button>
            ) : null
          }
        >
          {t(isAnalyst ? "emptyBody" : "emptyBodyReadOnly")}
        </Empty>
      ) : (
        <>
          {isAnalyst && !canSend && drafts.length > 0 ? (
            <div className="b-banner">
              <Info className="b-icon" aria-hidden />
              <span>{t("verifyFirst")}</span>
            </div>
          ) : null}
          <div className="b-card b-card--flush">
            <div className="b-tablewrap">
              <table className="b-table">
                <thead>
                  <tr>
                    <th scope="col">{t("col.partner")}</th>
                    <th scope="col">{t("col.request")}</th>
                    <th scope="col">{t("col.target")}</th>
                    <th scope="col">{t("col.deadline")}</th>
                    <th scope="col">{t("col.status")}</th>
                    <th scope="col">
                      <span className="c-sr">{t("col.preview")}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {takedowns.map((row) => (
                    <tr key={row.id} className={row.id === picked?.id ? "is-selected" : undefined}>
                      <td>
                        <span style={{ fontWeight: 500 }}>{row.partner.name}</span>
                      </td>
                      <td>
                        <EvidenceText text={row.summary} />
                      </td>
                      <td>
                        <Targets row={row} />
                      </td>
                      <td>
                        {row.sent_at && row.payload.response_deadline ? (
                          <>
                            {when.short(row.payload.response_deadline)}
                            {["sent", "received", "in_progress", "need_info"].includes(row.status) ? (
                              <div className="b-source">
                                {new Date(row.payload.response_deadline).getTime() > when.now
                                  ? t("left", {
                                      span: when.span(
                                        new Date(row.payload.response_deadline).getTime() - when.now,
                                      ),
                                    })
                                  : t("overdue")}
                              </div>
                            ) : null}
                          </>
                        ) : (
                          t("afterSending", { hours: row.partner.sla_hours ?? 24 })
                        )}
                      </td>
                      <td>
                        <TakedownStatusPill status={row.status} />
                      </td>
                      <td className="b-num">
                        <button
                          className="c-linkbtn"
                          type="button"
                          aria-pressed={row.id === picked?.id}
                          onClick={() => setPickedId(row.id)}
                        >
                          {t("preview")}
                        </button>
                        {row.id === picked?.id ? <p className="b-small">{t("shownBelow")}</p> : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div
              className="b-spread"
              style={{ padding: "12px 20px", borderTop: "1px solid var(--b-rule)", flexWrap: "wrap" }}
            >
              <span className="b-small">{t("footer", { count: takedowns.length })}</span>
              {isAnalyst && drafts.length > 0 ? (
                <button
                  className="b-btn b-btn--sm"
                  type="button"
                  disabled={busy !== null}
                  onClick={() => void prepare()}
                >
                  {t("redraft")}
                </button>
              ) : (
                <span className="b-small">{t("footerSource")}</span>
              )}
            </div>
          </div>

          {picked ? (
            <div className="b-card b-tile--peach-soft" id="request-preview">
              <div className="b-card__head" style={{ flexWrap: "wrap" }}>
                <div>
                  <h2 className="b-h3">
                    {t("previewTitle", { summary: picked.summary, partner: picked.partner.name })}
                  </h2>
                  <p className="b-small">{t(isDraft(picked) ? "previewDraft" : "previewSent")}</p>
                </div>
                {isAnalyst && isDraft(picked) ? (
                  <button
                    className="b-btn b-btn--sm"
                    type="button"
                    disabled={!canSend || busy !== null}
                    onClick={() => setConfirm(picked.id)}
                  >
                    {t("approveOne")}
                  </button>
                ) : null}
              </div>
              <RequestPayload row={picked} caseRef={detail.ref} />
            </div>
          ) : null}
        </>
      )}

      <Modal
        open={confirm !== null}
        onOpenChange={(open) => {
          if (!open) setConfirm(null);
        }}
        title={t("confirmTitle", { count: toSend.length })}
        description={
          packId
            ? rich("confirmBody", { ref: detail.ref, pack: packId })
            : rich("confirmBodyNoPack", { ref: detail.ref })
        }
        footer={
          <>
            <button className="b-btn" type="button" onClick={() => setConfirm(null)}>
              {t("cancel")}
            </button>
            <button
              className="b-btn b-btn--primary"
              type="button"
              disabled={busy !== null || toSend.length === 0}
              onClick={() => void send()}
            >
              {t("confirmSend")}
            </button>
          </>
        }
      >
        <ul className="b-list" style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {toSend.map((row) => (
            <li key={row.id} className="b-row">
              <div className="b-row__main">
                <p className="b-row__title">{row.partner.name}</p>
                <p className="b-row__sub">
                  <EvidenceText text={row.summary} />
                </p>
              </div>
              <span className="b-row__end">{t("replyIn", { hours: row.partner.sla_hours ?? 24 })}</span>
            </li>
          ))}
        </ul>
        <p className="b-small">{t("confirmNote", { name: you })}</p>
      </Modal>
    </>
  );
}
