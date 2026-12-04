"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, Check, CircleCheck, FileText, MessageSquare, Upload } from "lucide-react";
import { Ev } from "@/components/shared/evidence";
import { Pill } from "@/components/shared/status";
import { apiSend, useLive } from "@/lib/client/api";
import type { PartnerRequestDetail } from "@/lib/contracts";
import { useAction } from "../bits";
import { EvidenceDocument, readEvidence } from "../evidence-doc";
import { MINUTE, cx, hms } from "../format";
import { useT, useWhen } from "../hooks";
import { EvidenceText } from "../text";
import {
  Countdown,
  Empty,
  LoadError,
  Modal,
  SeverityPill,
  SkelLines,
  SoftSwap,
  TakedownStatusPill,
  Watermark,
  useToast,
} from "../ui";
import { useViewer } from "../viewer";

type Action = "received" | "action_taken" | "cant_act" | "need_info";
const OPEN = new Set(["sent", "received", "in_progress", "need_info"]);

export function PartnerRequestScreen({ requestId }: { requestId: string }) {
  const { t, rich } = useT("partner.request");
  const types = useT("partner.type").t;
  const { viewer } = useViewer();
  const when = useWhen();
  const toast = useToast();
  const { busy, run } = useAction();
  const path = `/api/partner/requests/${encodeURIComponent(requestId)}`;
  const detail = useLive<PartnerRequestDetail>(path);
  const [dialog, setDialog] = useState<"cant_act" | "need_info" | null>(null);
  const [note, setNote] = useState("");
  const [noteError, setNoteError] = useState(false);
  const [packOpen, setPackOpen] = useState(false);

  async function respond(action: Action, text?: string) {
    const result = await run(action, () =>
      apiSend<PartnerRequestDetail>(`${path}/respond`, { action, ...(text ? { note: text } : {}) }),
    );
    if (!result) return;
    detail.refresh();
    setDialog(null);
    setNote("");
    toast(t(`toast.${action}`));
  }

  function submitNote() {
    if (!dialog) return;
    const text = note.trim();
    // Can't act always needs a reason; the server refuses it without one as well.
    if (dialog === "cant_act" && !text) {
      setNoteError(true);
      return;
    }
    void respond(dialog, text || undefined);
  }

  if (detail.error && !detail.data) {
    return (
      <div className="b-page">
        {detail.error.code === "NOT_FOUND" ? (
          <Empty
            title={t("missingTitle")}
            action={
              <Link className="b-btn" href="/command/partner">
                {t("back")}
              </Link>
            }
          >
            {t("missingBody")}
          </Empty>
        ) : (
          <LoadError message={detail.error.message} onRetry={detail.refresh} />
        )}
      </div>
    );
  }
  if (!detail.data) {
    return (
      <div className="b-page">
        <div className="b-card">
          <SkelLines rows={8} />
        </div>
      </div>
    );
  }

  const { request, evidence_pack: pack, events } = detail.data;
  const content = pack ? readEvidence(pack) : null;
  const targets = request.targets.length > 0 ? request.targets : [request.indicator];
  const open = OPEN.has(request.status);
  const done = request.status === "resolved" || request.status === "action_taken";
  const deadline = request.payload.response_deadline;
  const name = viewer.partner_name ?? viewer.display_name;
  const typeLabel = types(request.request_type);
  const firstLive = content?.case?.first_live_at ?? null;
  const offline = request.verified_offline_at ?? request.actioned_at;
  const server = content?.indicators.find((item) => item.type === "ip");
  const tookMinutes =
    request.sent_at && request.actioned_at
      ? Math.max(0, Math.round((new Date(request.actioned_at).getTime() - new Date(request.sent_at).getTime()) / MINUTE))
      : null;

  let finding;
  if (done && tookMinutes !== null) {
    finding = t("findingDone", { minutes: tookMinutes, hours: request.partner.sla_hours ?? 24 });
  } else if (request.status === "cant_act") finding = t("findingCant");
  else if (request.status === "need_info") finding = t("findingNeedInfo");
  else if (deadline) {
    finding = t("findingOpen", { entity: request.payload.requesting_entity, time: when.short(deadline) });
  } else finding = t("findingPlain", { entity: request.payload.requesting_entity });

  const eventLabel = (event: string) => (t.has(`event.${event}`) ? t(`event.${event}`) : event);

  return (
    <div className="b-page">
      <div className="b-titlebar">
        <div style={{ display: "flex", flexDirection: "column", gap: 8, minWidth: 0 }}>
          <nav className="b-crumb" aria-label={t("crumbLabel")}>
            <Link href="/command/partner">{t("crumb")}</Link>
            <span aria-hidden="true">/</span>
            <span>{typeLabel}</span>
          </nav>
          <div className="b-row-gap" style={{ gap: "8px 10px" }}>
            <h1 className="b-h1">
              {typeLabel} <Ev>{request.indicator.display_value}</Ev>
            </h1>
            <SeverityPill severity={request.payload.urgency} />
            <TakedownStatusPill status={request.status} />
          </div>
          <p className="b-muted">{finding}</p>
        </div>
        {open ? null : (
          <Link className="b-btn" href="/command/partner">
            <ArrowLeft className="b-icon b-icon--dir" aria-hidden />
            {t("back")}
          </Link>
        )}
      </div>

      {done ? (
        <div className="b-banner b-banner--info" role="status">
          <CircleCheck className="b-icon" aria-hidden />
          <p>{t("thanks")}</p>
        </div>
      ) : null}

      <div className="b-grid b-grid--main" style={{ alignItems: "start" }}>
        <div className="b-stack" style={{ gap: 24, minWidth: 0 }}>
          {done && firstLive && offline ? (
            <section
              className="b-card b-tile--mint-soft"
              aria-label={t("clockLabel")}
              style={{ display: "flex", flexDirection: "column", gap: 14 }}
            >
              <div className="b-spread" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
                <div>
                  <p className="b-label">{t("clockStopped")}</p>
                  <p className="b-timer c-timer is-stopped">
                    <SoftSwap value={hms(new Date(offline).getTime() - new Date(firstLive).getTime())} />
                  </p>
                </div>
                <p className="b-row__title">{t("clockEnded", { time: when.short(offline) })}</p>
              </div>
              <div>
                <div className="b-expo">
                  <div className="b-expo__fill is-stopped" style={{ width: "100%" }} />
                  {request.sent_at ? (
                    <div
                      className="b-expo__tick"
                      style={{
                        insetInlineStart: `${Math.min(
                          100,
                          Math.max(
                            0,
                            ((new Date(request.sent_at).getTime() - new Date(firstLive).getTime()) /
                              Math.max(1, new Date(offline).getTime() - new Date(firstLive).getTime())) *
                              100,
                          ),
                        ).toFixed(1)}%`,
                      }}
                    />
                  ) : null}
                </div>
                <div className="b-expo__labels">
                  <span>{t("clockLive", { time: when.short(firstLive) })}</span>
                  {request.sent_at ? <span>{t("clockSent", { time: when.short(request.sent_at) })}</span> : null}
                  <span>{t("clockOffline", { time: when.short(offline) })}</span>
                </div>
              </div>
              <p className="b-small">{t("clockNote")}</p>
            </section>
          ) : null}

          <section className="b-card" aria-labelledby="pr-channel">
            <div className="b-card__head" style={{ flexWrap: "wrap" }}>
              <h2 className="b-h3" id="pr-channel">
                {t("channelTitle")}
              </h2>
              {done ? (
                <Pill tone="ok" icon={CircleCheck}>
                  {t("noResponse")}
                </Pill>
              ) : (
                <span className="b-small">{t("requestType", { type: typeLabel })}</span>
              )}
            </div>
            <dl className="b-kv" style={{ gridTemplateColumns: "minmax(88px, 132px) minmax(0, 1fr)" }}>
              <dt>{t("targets", { count: targets.length })}</dt>
              <dd>
                {targets.map((target, index) => (
                  <span key={target.id}>
                    {index > 0 ? ", " : null}
                    <Ev>{target.display_value}</Ev>
                  </span>
                ))}
              </dd>
              {server && request.partner.partner_type === "hosting" ? (
                <>
                  <dt>{t("server")}</dt>
                  <dd>{rich("serverValue", { ip: server.value })}</dd>
                </>
              ) : null}
              {firstLive ? (
                <>
                  <dt>{t("liveSince")}</dt>
                  <dd>{when.long(firstLive)}</dd>
                </>
              ) : null}
              {request.verified_offline_at ? (
                <>
                  <dt>{t("rechecked")}</dt>
                  <dd>{t("recheckedValue", { when: when.long(request.verified_offline_at) })}</dd>
                </>
              ) : null}
              <dt>{t("requestedBy")}</dt>
              <dd>{request.payload.requesting_entity}</dd>
              <dt>{t("contact")}</dt>
              <dd>{request.payload.contact}</dd>
              {request.reason ? (
                <>
                  <dt>{t("yourNote")}</dt>
                  <dd>{request.reason}</dd>
                </>
              ) : null}
            </dl>
          </section>

          <section className="b-card" aria-labelledby="pr-why">
            <div className="b-card__head" style={{ flexWrap: "wrap" }}>
              <h2 className="b-h3" id="pr-why">
                {t("whyTitle")}
              </h2>
              <span className="b-small">{t("whyMeta")}</span>
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 20 }}>
              <ol className="b-list" style={{ flex: "1 1 340px", minWidth: 0, listStyle: "none", margin: 0, padding: 0 }}>
                {request.payload.why_fake.map((reason, index) => (
                  <li key={reason} className="b-row" style={{ alignItems: "flex-start" }}>
                    <span className="b-mono b-muted">{index + 1}</span>
                    <p className="b-row__main">
                      <EvidenceText text={reason} />
                    </p>
                  </li>
                ))}
              </ol>
              {content && content.screenshots.length > 0 ? (
                <figure style={{ flex: "0 1 240px", minWidth: 200, margin: 0, display: "flex", flexDirection: "column", gap: 6 }}>
                  <Watermark style={{ flex: "1 1 auto" }} />
                  <figcaption className="b-small">{t("screenshot")}</figcaption>
                </figure>
              ) : null}
            </div>
          </section>

          <section className="b-card" aria-labelledby="pr-evidence">
            <div className="b-card__head" style={{ flexWrap: "wrap" }}>
              <h2 className="b-h3" id="pr-evidence">
                {t("packTitle")}
              </h2>
              {pack ? (
                <button className="b-btn" type="button" onClick={() => setPackOpen(true)}>
                  <FileText className="b-icon" aria-hidden />
                  {t("openPack")}
                </button>
              ) : null}
            </div>
            {pack ? (
              <>
                <dl className="b-kv" style={{ gridTemplateColumns: "minmax(88px, 132px) minmax(0, 1fr)" }}>
                  <dt>{t("pack")}</dt>
                  <dd>
                    <Ev>{pack.id}</Ev>
                  </dd>
                  <dt>{t("sha")}</dt>
                  <dd>
                    <Ev>{pack.sha256}</Ev>
                  </dd>
                </dl>
                <p className="b-small" style={{ marginTop: 10 }}>
                  {t("packHint")}
                </p>
              </>
            ) : (
              <p className="b-muted">{t("noPack")}</p>
            )}
          </section>

          <div className="b-well">
            <p>{request.payload.legal_basis}</p>
            <p className="b-small" style={{ marginTop: 4 }}>
              {t("simulated")}
            </p>
          </div>
        </div>

        <div className="b-stack" style={{ gap: 24, minWidth: 0 }}>
          {open && deadline ? (
            <section className="b-card b-tile--butter-soft" aria-label={t("deadlineLabel")} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <p className="b-label">{t("timeLeft")}</p>
              <Countdown until={deadline} />
              <p className="b-row__title">{t("replyBy", { time: when.short(deadline) })}</p>
              <p className="b-small">
                {request.sent_at ? t("sentAt", { when: when.long(request.sent_at) }) : null}{" "}
                {t("agreed", { hours: request.partner.sla_hours ?? 24 })}
              </p>
            </section>
          ) : null}

          {open ? (
            <section className="b-card" aria-labelledby="pr-response" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div>
                <h2 className="b-h3" id="pr-response">
                  {t("responseTitle")}
                </h2>
                <p className="b-muted">{t("responseBody")}</p>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <button
                  className="b-btn b-btn--block"
                  type="button"
                  disabled={busy !== null || request.status !== "sent"}
                  onClick={() => void respond("received")}
                >
                  {request.status === "sent" ? t("received") : t("receivedDone")}
                </button>
                <button
                  className="b-btn b-btn--primary b-btn--block"
                  type="button"
                  disabled={busy !== null}
                  onClick={() => void respond("action_taken")}
                >
                  {t("actionTaken")}
                </button>
                <button
                  className="b-btn b-btn--danger b-btn--block"
                  type="button"
                  disabled={busy !== null}
                  onClick={() => {
                    setNoteError(false);
                    setDialog("cant_act");
                  }}
                >
                  {t("cantAct")}
                </button>
                <button
                  className="b-btn b-btn--block"
                  type="button"
                  disabled={busy !== null}
                  onClick={() => {
                    setNoteError(false);
                    setDialog("need_info");
                  }}
                >
                  {t("needInfo")}
                </button>
              </div>
              <p className="b-small">{t("cantActHint")}</p>
            </section>
          ) : null}

          <section className="b-card" aria-labelledby="pr-history">
            <div className="b-card__head">
              <h2 className="b-h3" id="pr-history">
                {t("historyTitle")}
              </h2>
            </div>
            <ol className="b-steps">
              {events
                .filter((event) => event.event !== "drafted")
                .map((event) => (
                  <li key={event.id} className="b-step is-done">
                    <span className="b-step__dot">
                      <Check className="b-icon" aria-hidden />
                    </span>
                    <div className="b-step__body">
                      <div className="b-spread" style={{ alignItems: "baseline" }}>
                        <p className="b-step__title">{eventLabel(event.event)}</p>
                        <span className="b-small" style={{ flex: "none" }}>
                          {when.short(event.created_at)}
                        </span>
                      </div>
                      <p className="b-step__meta">
                        {t("by", { name: event.actor_name })}
                        {event.note && event.event !== "sent" && event.event !== "recheck" ? `: ${event.note}` : ""}
                      </p>
                    </div>
                  </li>
                ))}
            </ol>
          </section>

          {done ? (
            <div className="b-well">
              <p className="b-row__title">{t("nothingMore")}</p>
              <p className="b-muted" style={{ marginTop: 4 }}>
                {t("nothingMoreBody")}
              </p>
            </div>
          ) : (
            <section className="b-card" aria-label={t("laterLabel")} style={{ paddingBlock: 8 }}>
              <div className="b-list">
                {(
                  [
                    ["proof", Upload],
                    ["thread", MessageSquare],
                  ] as const
                ).map(([key, Icon]) => (
                  <div key={key} className="b-row" aria-disabled="true" style={{ flexWrap: "wrap" }}>
                    <Icon className="b-icon b-muted" aria-hidden />
                    <div className="b-row__main">
                      <p className="b-row__title b-muted">{t(`later.${key}`)}</p>
                      <p className="b-row__sub">{t("later.notYet")}</p>
                    </div>
                    <Pill tone="plain">{t("p1")}</Pill>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>

      <Modal
        open={dialog !== null}
        onOpenChange={(next) => {
          if (!next) setDialog(null);
        }}
        title={dialog === "need_info" ? t("infoTitle") : t("cantTitle")}
        description={t("dialogBody", { entity: request.payload.requesting_entity })}
        footer={
          <>
            <button className="b-btn" type="button" onClick={() => setDialog(null)}>
              {t("cancel")}
            </button>
            <button className="b-btn b-btn--primary" type="button" disabled={busy !== null} onClick={submitNote}>
              {dialog === "need_info" ? t("sendQuestion") : t("sendReason")}
            </button>
          </>
        }
      >
        <div className="b-field">
          <label htmlFor="pr-note">{dialog === "need_info" ? t("infoLabel") : t("reasonLabel")}</label>
          <textarea
            className={cx("b-textarea", noteError && "is-error")}
            id="pr-note"
            aria-required={dialog === "cant_act"}
            aria-invalid={noteError}
            aria-describedby={noteError ? "pr-note-hint" : undefined}
            placeholder={dialog === "need_info" ? t("infoPlaceholder") : t("reasonPlaceholder")}
            style={{ minHeight: 104 }}
            maxLength={2000}
            value={note}
            onChange={(event) => {
              setNote(event.target.value);
              if (event.target.value.trim()) setNoteError(false);
            }}
          />
          {noteError ? (
            <p className="b-hint b-hint--error" id="pr-note-hint">
              {t("reasonMissing")}
            </p>
          ) : null}
        </div>
      </Modal>

      <Modal open={packOpen} onOpenChange={setPackOpen} title={t("packTitle")} description={t("packDialogBody", { name })} wide>
        {pack ? <EvidenceDocument pack={pack} /> : null}
        <div className="b-dialog__foot">
          <button className="b-btn" type="button" onClick={() => setPackOpen(false)}>
            {t("close")}
          </button>
        </div>
      </Modal>
    </div>
  );
}
