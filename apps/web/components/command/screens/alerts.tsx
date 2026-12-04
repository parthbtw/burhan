"use client";

import { useState } from "react";
import Link from "next/link";
import { CircleCheck, Megaphone, Pencil, Sparkles, TriangleAlert } from "lucide-react";
import { Ev } from "@/components/shared/evidence";
import { BurhanLogo } from "@/components/shared/logo";
import { Pill } from "@/components/shared/status";
import { apiSend, useLive } from "@/lib/client/api";
import type { AlertRecord, CaseSummary } from "@/lib/contracts";
import { PageHead, caseHref, useAction } from "../bits";
import { longDay } from "../format";
import { useT, useWhen } from "../hooks";
import { personaLabel, type Role } from "../roles";
import { Empty, LoadError, Loaded, Modal, SkelLines, useToast } from "../ui";
import { useViewer } from "../viewer";

interface Draft {
  titleEn: string;
  bodyEn: string;
  titleAr: string;
  bodyAr: string;
}

const toDraft = (alert: AlertRecord): Draft => ({
  titleEn: alert.title.en,
  bodyEn: alert.body.en,
  titleAr: alert.title.ar,
  bodyAr: alert.body.ar,
});

// How the warning will look at the top of the Burhan Verify home screen, in one language.
function Preview({ language, title, body }: { language: "en" | "ar"; title: string; body: string }) {
  const { t } = useT("alerts");
  return (
    <div className="b-stack" style={{ gap: 8 }}>
      <span className="b-label">{t(language === "en" ? "english" : "arabic")}</span>
      <div className="b-card b-card--flush b-tile--peach-soft">
        <div className="b-root b-root--verify" lang={language} dir={language === "ar" ? "rtl" : "ltr"}>
          <div className="b-vtop">
            <div className="b-vtop__title">
              <BurhanLogo />
              {language === "ar" ? "برهان" : "Burhan"}
            </div>
            <span className="b-small" lang={language === "ar" ? "en" : "ar"} style={{ paddingInlineEnd: 8 }}>
              {language === "ar" ? "English" : "العربية"}
            </span>
          </div>
          <div style={{ padding: 16 }}>
            <div className="b-banner b-tile--blush-soft" role="status">
              <TriangleAlert className="b-icon" aria-hidden />
              <div style={{ minWidth: 0 }}>
                <p className="b-row__title">{title}</p>
                <p>{body}</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function Editor({
  alert,
  caseRef,
  onChanged,
}: {
  alert: AlertRecord;
  caseRef: string | null;
  onChanged: () => void;
}) {
  const { t, rich } = useT("alerts");
  const common = useT("common").t;
  const toast = useToast();
  const { viewer } = useViewer();
  const { busy, run } = useAction();
  const [draft, setDraft] = useState<Draft>(() => toDraft(alert));
  const [saved, setSaved] = useState<Draft>(() => toDraft(alert));
  const [confirm, setConfirm] = useState(false);

  const editable = alert.status === "draft";
  const dirty = editable && JSON.stringify(draft) !== JSON.stringify(saved);
  const complete = Object.values(draft).every((value) => value.trim().length > 0);
  const set = (key: keyof Draft, value: string) => setDraft((current) => ({ ...current, [key]: value }));
  const you = personaLabel({ ...viewer, role: viewer.role as Role });

  const saveBody = () => ({
    ...(alert.case_id ? { case_id: alert.case_id } : {}),
    title: { en: draft.titleEn.trim(), ar: draft.titleAr.trim() },
    body: { en: draft.bodyEn.trim(), ar: draft.bodyAr.trim() },
  });

  async function save() {
    const result = await run("save", () => apiSend<AlertRecord>("/api/command/alerts", saveBody()));
    if (!result) return;
    setSaved(draft);
    onChanged();
    toast(t("savedToast"));
  }

  // A person approves, then publishes. One confirmed click runs both steps in order.
  async function publish() {
    const id = encodeURIComponent(alert.id);
    const result = await run("publish", async () => {
      if (dirty) await apiSend<AlertRecord>("/api/command/alerts", saveBody());
      if (alert.status === "draft") await apiSend<AlertRecord>(`/api/command/alerts/${id}/approve`);
      return apiSend<AlertRecord>(`/api/command/alerts/${id}/publish`);
    });
    setConfirm(false);
    onChanged();
    if (result) toast(t("publishedToast"));
  }

  return (
    <>
      <div className="b-titlebar">
        <div style={{ minWidth: 0 }}>
          <h1 className="b-h1">{t("title")}</h1>
          <p className="b-muted">
            {caseRef ? rich("findingDraft", { ref: caseRef }) : t("findingDraftPlain")}
          </p>
        </div>
        <div className="b-row-gap c-actions">
          {editable ? (
            <button className="b-btn" type="button" disabled={!dirty || !complete || busy !== null} onClick={() => void save()}>
              {t("save")}
            </button>
          ) : null}
          <button className="b-btn b-btn--primary" type="button" disabled={!complete || busy !== null} onClick={() => setConfirm(true)}>
            <Megaphone className="b-icon" aria-hidden />
            {t(alert.status === "draft" ? "approvePublish" : "publish")}
          </button>
        </div>
      </div>

      <div className="b-grid b-grid--main" style={{ alignItems: "start" }}>
        <div className="b-stack" style={{ gap: 24, minWidth: 0 }}>
          <div className="b-card b-stack">
            <div className="b-spread" style={{ flexWrap: "wrap" }}>
              <div className="b-row-gap" style={{ gap: 10 }}>
                <h2 className="b-h2">{t("draftTitle")}</h2>
                {alert.status === "draft" ? (
                  <Pill tone="plain" icon={Pencil}>
                    {t("status.draft")}
                  </Pill>
                ) : (
                  <Pill tone="info" icon={CircleCheck}>
                    {t("status.approved")}
                  </Pill>
                )}
              </div>
              {caseRef ? (
                <span className="b-small">
                  {rich("forCase", {
                    ref: caseRef,
                    link: (chunks) => <Link href={caseHref(caseRef)}>{chunks}</Link>,
                  })}
                </span>
              ) : null}
            </div>
            {alert.ai_generated ? (
              <p className="b-ai">
                <Sparkles className="b-icon" style={{ width: 14, height: 14 }} aria-hidden />
                {t("aiDraft")}
              </p>
            ) : (
              <p className="b-small">{t("templateDraft")}</p>
            )}
            {editable ? null : (
              <p className="b-small">{t("approvedBy", { name: alert.approved_by ?? common("unknown") })}</p>
            )}
            <div className="b-grid b-grid--2" style={{ gap: 20 }}>
              <div className="b-stack" style={{ gap: 14 }}>
                <h3 className="b-h3">{t("english")}</h3>
                <div className="b-field">
                  <label htmlFor="warn-title-en">{t("fieldTitle")}</label>
                  <input
                    className="b-input"
                    id="warn-title-en"
                    type="text"
                    value={draft.titleEn}
                    disabled={!editable}
                    maxLength={160}
                    onChange={(event) => set("titleEn", event.target.value)}
                  />
                </div>
                <div className="b-field">
                  <label htmlFor="warn-body-en">{t("fieldBody")}</label>
                  <textarea
                    className="b-textarea"
                    id="warn-body-en"
                    rows={7}
                    style={{ minHeight: 168 }}
                    value={draft.bodyEn}
                    disabled={!editable}
                    maxLength={600}
                    onChange={(event) => set("bodyEn", event.target.value)}
                  />
                </div>
              </div>
              <div className="b-stack" style={{ gap: 14 }}>
                <h3 className="b-h3">{t("arabic")}</h3>
                <div className="b-field">
                  <label htmlFor="warn-title-ar">{t("fieldTitleAr")}</label>
                  <input
                    className="b-input"
                    id="warn-title-ar"
                    type="text"
                    dir="rtl"
                    lang="ar"
                    value={draft.titleAr}
                    disabled={!editable}
                    maxLength={160}
                    onChange={(event) => set("titleAr", event.target.value)}
                  />
                </div>
                <div className="b-field">
                  <label htmlFor="warn-body-ar">{t("fieldBodyAr")}</label>
                  <textarea
                    className="b-textarea"
                    id="warn-body-ar"
                    rows={7}
                    dir="rtl"
                    lang="ar"
                    style={{ minHeight: 168 }}
                    value={draft.bodyAr}
                    disabled={!editable}
                    maxLength={600}
                    onChange={(event) => set("bodyAr", event.target.value)}
                  />
                </div>
              </div>
            </div>
            {complete ? null : <p className="b-hint b-hint--error">{t("incomplete")}</p>}
            <p className="b-small">{t("publishNote")}</p>
          </div>
        </div>

        <div className="b-card b-stack" style={{ minWidth: 0 }}>
          <div className="b-spread" style={{ flexWrap: "wrap" }}>
            <h2 className="b-h2">{t("previewTitle")}</h2>
            <span className="b-small">{t("previewWhere")}</span>
          </div>
          <Preview language="en" title={draft.titleEn} body={draft.bodyEn} />
          <Preview language="ar" title={draft.titleAr} body={draft.bodyAr} />
        </div>
      </div>

      <Modal
        open={confirm}
        onOpenChange={setConfirm}
        title={t("confirmTitle")}
        description={t("confirmBody")}
        footer={
          <>
            <button className="b-btn" type="button" onClick={() => setConfirm(false)}>
              {common("cancel")}
            </button>
            <button className="b-btn b-btn--primary" type="button" disabled={busy !== null} onClick={() => void publish()}>
              {t("confirmPublish")}
            </button>
          </>
        }
      >
        <div className="b-well" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div>
            <p className="b-small">{t("confirmEn")}</p>
            <p className="b-row__title">{draft.titleEn}</p>
          </div>
          <div>
            <p className="b-small">{t("confirmAr")}</p>
            <p className="b-row__title" lang="ar" dir="rtl">
              {draft.titleAr}
            </p>
          </div>
        </div>
        <p className="b-small">
          {caseRef ? rich("confirmNote", { name: you, ref: caseRef }) : t("confirmNotePlain", { name: you })}
        </p>
      </Modal>
    </>
  );
}

export function AlertsScreen() {
  const { t, rich } = useT("alerts");
  const when = useWhen();
  const toast = useToast();
  const { busy, run } = useAction();
  const alerts = useLive<{ alerts: AlertRecord[] }>("/api/command/alerts");
  const cases = useLive<{ cases: CaseSummary[] }>("/api/command/cases");

  const all = alerts.data?.alerts ?? [];
  const pending = all.find((row) => row.status === "draft") ?? all.find((row) => row.status === "approved");
  const published = all.filter((row) => row.status === "published");
  const refOf = (caseId: string | null) =>
    caseId ? (cases.data?.cases.find((item) => item.id === caseId)?.ref ?? null) : null;
  // Verified cases that have no warning yet can get a template draft.
  const withAlert = new Set(all.map((row) => row.case_id));
  const candidates = (cases.data?.cases ?? []).filter(
    (item) => item.identified_at && item.status !== "closed" && !withAlert.has(item.id),
  );

  async function draftFor(item: CaseSummary) {
    const result = await run(item.id, () => apiSend<AlertRecord>("/api/command/alerts", { case_id: item.id }));
    if (!result) return;
    alerts.refresh();
    toast(t("draftedToast"));
  }

  return (
    <div className="b-page">
      {alerts.error && !alerts.data ? (
        <>
          <PageHead title={t("title")} />
          <LoadError title={t("errorTitle")} message={alerts.error.message} onRetry={alerts.refresh} />
        </>
      ) : !alerts.data ? (
        <>
          <PageHead title={t("title")} />
          <div className="b-card">
            <SkelLines rows={6} />
          </div>
        </>
      ) : pending ? (
        <Editor
          key={`${pending.id}:${pending.status}`}
          alert={pending}
          caseRef={refOf(pending.case_id)}
          onChanged={alerts.refresh}
        />
      ) : (
        <>
          <PageHead title={t("title")} finding={t("findingNone", { count: published.length })} />
          <Empty title={t("emptyTitle")}>{t("emptyBody")}</Empty>
          {candidates.length > 0 ? (
            <div className="b-card">
              <h2 className="b-h3">{t("candidatesTitle")}</h2>
              <div className="b-list" style={{ marginTop: 6 }}>
                {candidates.map((item) => (
                  <div key={item.id} className="b-row" style={{ flexWrap: "wrap" }}>
                    <div className="b-row__main">
                      <p className="b-row__title">{item.title}</p>
                      <p className="b-row__sub">
                        <Ev>{item.ref}</Ev>
                      </p>
                    </div>
                    <button className="b-btn b-btn--sm" type="button" disabled={busy !== null} onClick={() => void draftFor(item)}>
                      {t("draftFor")}
                    </button>
                  </div>
                ))}
              </div>
              <p className="b-small" style={{ marginTop: 10 }}>
                {t("candidatesNote")}
              </p>
            </div>
          ) : null}
        </>
      )}

      {alerts.data ? (
        <Loaded ready skeleton={null}>
          <div className="b-card">
            <div className="b-card__head">
              <h2 className="b-h2">{t("publishedTitle")}</h2>
              <span className="b-small">{t("publishedCount", { count: published.length })}</span>
            </div>
            {published.length === 0 ? (
              <p className="b-muted">{t("publishedNone")}</p>
            ) : (
              <div className="b-list">
                {published.map((row) => {
                  const ref = refOf(row.case_id);
                  return (
                    <div key={row.id} className="b-row" style={{ flexWrap: "wrap" }}>
                      <div className="b-row__main">
                        <p className="b-row__title">{row.title.en}</p>
                        <p className="b-row__title" lang="ar" dir="rtl" style={{ textAlign: "start" }}>
                          {row.title.ar}
                        </p>
                        <p className="b-row__sub">
                          {row.published_at
                            ? when.now > 0 && when.now - new Date(row.published_at).getTime() < 86_400_000
                              ? t("publishedAt", { when: when.long(row.published_at) })
                              : t("publishedOn", { date: longDay(row.published_at) })
                            : null}{" "}
                          {ref ? rich("publishedCase", { ref }) : null}
                        </p>
                      </div>
                      <Pill tone="ok" icon={CircleCheck}>
                        {t("status.published")}
                      </Pill>
                    </div>
                  );
                })}
              </div>
            )}
            <p className="b-small" style={{ marginTop: 10 }}>
              {t("publishedNote")}
            </p>
          </div>
        </Loaded>
      ) : null}
    </div>
  );
}
