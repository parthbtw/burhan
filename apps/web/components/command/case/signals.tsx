"use client";

import { useState } from "react";
import Link from "next/link";
import { Check } from "lucide-react";
import { Ev } from "@/components/shared/evidence";
import { Pill } from "@/components/shared/status";
import { apiSend, useLive } from "@/lib/client/api";
import type { CaseDetail, CaseEvent, Signal } from "@/lib/contracts";
import { caseHref, useAction } from "../bits";
import { MINUTE, cx, shortStamp } from "../format";
import { useT, useWhen } from "../hooks";
import { EvidenceText } from "../text";
import { LoadError, Loaded, SkelLines, useToast } from "../ui";
import { useViewer } from "../viewer";
import { CaseHead, MiniClock, useCase } from "./frame";

const FIRST_PAGE = 9;
type Language = "all" | "en" | "ar";

function SignalsCard() {
  const { t, rich } = useT("signals");
  const { detail } = useCase();
  const { isAnalyst } = useViewer();
  const when = useWhen();
  // Individual reports are an analyst view. Other roles see the count only.
  const signals = useLive<{ signals: Signal[]; total: number }>(
    isAnalyst ? `/api/command/signals?case_id=${encodeURIComponent(detail.id)}&limit=500` : null,
  );
  const [language, setLanguage] = useState<Language>("all");
  const [showAll, setShowAll] = useState(false);

  const all = signals.data?.signals ?? [];
  const english = all.filter((row) => row.language === "en").length;
  const arabic = all.filter((row) => row.language === "ar").length;
  const filtered = all.filter((row) => language === "all" || row.language === language);
  const visible = showAll ? filtered : filtered.slice(0, FIRST_PAGE);
  const rest = filtered.slice(FIRST_PAGE);
  const oldest = filtered[filtered.length - 1];

  return (
    <div className="b-card" style={{ minWidth: 0 }}>
      <div className="b-card__head" style={{ flexWrap: "wrap" }}>
        <h2 className="b-h3">{t("title", { count: detail.report_count })}</h2>
        <span className="b-small">{t("redacted")}</span>
      </div>
      {!isAnalyst ? (
        <p className="b-muted">{t("analystOnly", { count: detail.report_count })}</p>
      ) : signals.error ? (
        <LoadError message={signals.error.message} onRetry={signals.refresh} />
      ) : (
        <Loaded ready={Boolean(signals.data)} skeleton={<SkelLines rows={6} />}>
          {all.length === 0 ? (
            <p className="b-muted">{t("empty")}</p>
          ) : (
            <>
              <div className="b-chips" role="group" aria-label={t("filterLabel")}>
                {(
                  [
                    ["all", t("all", { count: all.length })],
                    ["en", t("english", { count: english })],
                    ["ar", t("arabic", { count: arabic })],
                  ] as Array<[Language, string]>
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    className={cx("b-chip", language === id && "is-selected")}
                    aria-pressed={language === id}
                    onClick={() => setLanguage(id)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="b-list" style={{ marginTop: 8 }}>
                {visible.map((row, index) => {
                  const fresh = when.now - new Date(row.created_at).getTime() < 5 * MINUTE;
                  const others = row.indicators.filter((item) => item.type !== "domain" && item.type !== "url");
                  return (
                    <div key={row.id} className="b-row" style={{ alignItems: "flex-start" }}>
                      <span
                        className={index === 0 && fresh ? undefined : "b-muted"}
                        style={{ flex: "none", minWidth: "3.2em", fontWeight: index === 0 && fresh ? 500 : undefined }}
                      >
                        {when.short(row.created_at)}
                      </span>
                      <div className="b-row__main">
                        <p className="c-clamp" dir="auto" lang={row.language ?? undefined}>
                          <EvidenceText text={row.content_redacted ?? ""} />
                        </p>
                        <p className="b-row__sub">
                          {fresh ? <Pill tone="info">{t("new")}</Pill> : null}{" "}
                          {row.channel_type ? t(`channel.${row.channel_type}`) : null}
                          {others.map((item) => (
                            <span key={item.id}>
                              {", "}
                              <Ev>{item.display_value}</Ev>
                            </span>
                          ))}
                        </p>
                      </div>
                      <Pill tone="plain">
                        {row.language === "ar" ? t("langAr") : row.language === "en" ? t("langEn") : t("langOther")}
                      </Pill>
                    </div>
                  );
                })}
                {rest.length > 0 ? (
                  <div className="b-row">
                    <div className="b-row__main">
                      <p className="b-row__sub">
                        {showAll
                          ? t("showingAll", { count: filtered.length })
                          : oldest
                            ? rich("earlier", { count: rest.length, first: when.short(oldest.created_at) })
                            : null}
                      </p>
                    </div>
                    <button
                      className="b-btn b-btn--sm"
                      type="button"
                      aria-expanded={showAll}
                      onClick={() => setShowAll((value) => !value)}
                    >
                      {showAll ? t("showFewer") : t("showMore", { count: rest.length })}
                    </button>
                  </div>
                ) : null}
              </div>
            </>
          )}
        </Loaded>
      )}
    </div>
  );
}

function eventTitle(
  event: CaseEvent,
  t: ReturnType<typeof useT>["t"],
  statusLabel: ReturnType<typeof useT>["t"],
): string {
  if (event.event_type === "status_change") {
    if (!event.from_status) return t("event.opened");
    if (event.to_status === "verified") return t("event.verified", { name: event.actor_name });
    return t("event.moved", {
      name: event.actor_name,
      status: event.to_status ? statusLabel(event.to_status) : "",
    });
  }
  return t(`event.${event.event_type}`, { name: event.actor_name });
}

function TimelineCard() {
  const { t } = useT("timeline");
  const statusLabel = useT("status.case").t;
  const { detail, takedowns, key, refresh } = useCase();
  const { isAnalyst } = useViewer();
  const toast = useToast();
  const { busy, run } = useAction();
  const [note, setNote] = useState("");
  const unsent = detail.status === "verified" && !takedowns.some((row) => row.sent_at);

  async function comment() {
    const text = note.trim();
    if (!text) return;
    const result = await run("comment", () =>
      apiSend<CaseDetail>(`/api/command/cases/${encodeURIComponent(key)}/comments`, { note: text }),
    );
    if (!result) return;
    setNote("");
    refresh();
    toast(t("commentAdded"));
  }

  return (
    <div className="b-card" id="timeline" style={{ minWidth: 0 }}>
      <div className="b-card__head">
        <h2 className="b-h3">{t("title")}</h2>
        <span className="b-small">{t("dubai")}</span>
      </div>
      <ol className="b-steps">
        {detail.events.map((event) => (
          <li key={event.id} className="b-step is-done">
            <span className="b-step__dot">
              <Check className="b-icon" aria-hidden />
            </span>
            <div className="b-step__body">
              <div className="b-spread" style={{ alignItems: "baseline" }}>
                <p className="b-step__title">{eventTitle(event, t, statusLabel)}</p>
                <span className="b-step__meta" style={{ flex: "none" }}>
                  {shortStamp(event.created_at)}
                </span>
              </div>
              {event.event_type === "comment" ? (
                <div className="b-well" style={{ marginTop: 8, padding: "10px 12px" }}>
                  <p className="b-small">
                    {t("commentBy", { name: event.actor_name, time: shortStamp(event.created_at) })}
                  </p>
                  <p style={{ marginTop: 4 }}>{event.note}</p>
                </div>
              ) : event.note ? (
                <p className="b-step__meta">
                  <EvidenceText text={event.note} />
                </p>
              ) : null}
            </div>
          </li>
        ))}
        {unsent ? (
          <li className="b-step is-pending">
            <span className="b-step__dot" />
            <div className="b-step__body">
              <p className="b-step__title">{t("unsent")}</p>
              {isAnalyst ? (
                <p className="b-step__meta">
                  <Link href={caseHref(detail.ref, "takedowns")}>{t("prepare")}</Link>
                </p>
              ) : null}
            </div>
          </li>
        ) : null}
      </ol>
      {isAnalyst ? (
        <div className="b-field" style={{ paddingTop: 16, borderTop: "1px solid var(--b-rule)" }}>
          <label htmlFor="case-comment">{t("commentLabel")}</label>
          <textarea
            className="b-textarea"
            id="case-comment"
            style={{ minHeight: 84 }}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder={t("commentPlaceholder")}
          />
          <div className="b-spread" style={{ flexWrap: "wrap" }}>
            <span className="b-hint">{t("commentHint")}</span>
            <button
              className="b-btn b-btn--primary"
              type="button"
              disabled={busy !== null || !note.trim()}
              onClick={() => void comment()}
            >
              {t("commentAdd")}
            </button>
          </div>
        </div>
      ) : (
        <p className="b-small" style={{ paddingTop: 12, borderTop: "1px solid var(--b-rule)" }}>
          {t("commentReadOnly")}
        </p>
      )}
    </div>
  );
}

// Signals and Timeline share one board (design C09). The tab decides which card comes first
// when the two columns stack on a phone.
export function SignalsTimelineTab({ focus }: { focus: "signals" | "timeline" }) {
  const { t } = useT("signals");
  const { detail } = useCase();
  return (
    <>
      <CaseHead
        finding={
          focus === "signals"
            ? t("finding", { count: detail.report_count })
            : t("findingTimeline", { count: detail.events.length })
        }
        actions={<MiniClock />}
      />
      <div className="b-grid b-grid--2" style={{ alignItems: "start" }}>
        {focus === "signals" ? (
          <>
            <SignalsCard />
            <TimelineCard />
          </>
        ) : (
          <>
            <TimelineCard />
            <SignalsCard />
          </>
        )}
      </div>
    </>
  );
}
