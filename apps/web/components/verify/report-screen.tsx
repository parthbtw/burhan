"use client";

import { useId, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Check, CircleCheck, Copy, Info } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Ev } from "@/components/shared/evidence";
import { VerdictPill } from "@/components/shared/status";
import { ApiError, apiSend } from "@/lib/client/api";
import { MAX_TEXT_LENGTH, type CheckResult, type ReportRequest, type ReportResponse } from "@/lib/contracts";
import { EvName } from "./evidence-text";
import { cx, displayUrl, formatTime, isTodayInDubai, pick } from "./format";
import { CheckRow, SuccessCheck, SwapText, Toggle } from "./motion";
import { Proof } from "./proof";
import { Screen } from "./screen";
import { useShell } from "./shell";
import { ErrorBanner } from "./states";
import { storageKeys, useStoredJson, useStoredResult, writeStored, type ReportDraft } from "./storage";

interface Sent {
  response: ReportResponse;
  // When an analyst confirmed the campaign, if the check result said so.
  confirmedAt: string | null;
}

export function ReportScreen() {
  const t = useTranslations("verify");
  const params = useSearchParams();
  const checkId = params.get("check");
  const stored = useStoredResult(checkId);
  const draft = useStoredJson<ReportDraft>(checkId ? null : storageKeys.reportDraft);
  const [sent, setSent] = useState<Sent | null>(null);
  const backHref = checkId && stored.status === "found" ? `/verify/result/${encodeURIComponent(checkId)}` : "/verify";

  if (sent) {
    return (
      <Screen active="check" title={t("titles.reportSent")} back={{ href: "/verify", label: t("back.toHome") }}>
        <ReportSent sent={sent} />
      </Screen>
    );
  }

  const loading = stored.status === "loading" || draft.status === "loading";
  return (
    <Screen
      active="check"
      title={t("titles.report")}
      heading
      back={{ href: backHref, label: checkId && stored.status === "found" ? t("back.toResult") : t("back.toHome") }}
      busy={loading}
    >
      {loading ? null : (
        <ReportForm
          result={stored.status === "found" ? stored.value : null}
          initialText={draft.status === "found" ? draft.value.text : ""}
          onSent={setSent}
        />
      )}
    </Screen>
  );
}

function ReportForm({
  result,
  initialText,
  onSent,
}: {
  result: CheckResult | null;
  initialText: string;
  onSent: (sent: Sent) => void;
}) {
  const t = useTranslations("verify");
  const status = useTranslations("status");
  const locale = useLocale();
  const { toast } = useShell();
  const whatId = useId();
  const privacyId = useId();
  const anonLabelId = useId();
  const anonHintId = useId();
  const contactId = useId();
  const contactHintId = useId();
  const textId = useId();
  const consentErrorId = useId();
  const textRef = useRef<HTMLTextAreaElement | null>(null);
  const [text, setText] = useState(result?.text ?? initialText);
  const [anonymous, setAnonymous] = useState(true);
  const [contact, setContact] = useState("");
  const [consent, setConsent] = useState(false);
  const [problem, setProblem] = useState<"consent" | "text" | null>(null);
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState<"generic" | "rate" | null>(null);

  const link = result?.indicators.find((indicator) => indicator.type === "url" || indicator.type === "payment_link")
    ?? result?.indicators.find((indicator) => indicator.type === "domain")
    ?? null;
  const senderFound = result?.indicators.find((indicator) => indicator.type === "sms_sender") ?? null;

  async function send() {
    const body = (result?.text ?? text).trim();
    if (!body) {
      setProblem("text");
      textRef.current?.focus();
      return;
    }
    if (!consent) {
      setProblem("consent");
      return;
    }
    setProblem(null);
    setFailure(null);
    setSending(true);
    const request: ReportRequest = {
      text: body,
      consent: true,
      anonymous,
      language: locale === "ar" ? "ar" : "en",
    };
    if (result) {
      request.check_id = result.check_id;
      request.input_type = result.input_type;
    }
    if (!anonymous && contact.trim()) request.contact = contact.trim();
    try {
      const response = await apiSend<ReportResponse>("/api/verify/report", request);
      writeStored(storageKeys.reported, true);
      toast(t("report.toast"));
      onSent({ response, confirmedAt: result?.verdict === "confirmed_fake" ? result.confirmed_at : null });
    } catch (caught) {
      setFailure(caught instanceof ApiError && caught.code === "RATE_LIMITED" ? "rate" : "generic");
    } finally {
      setSending(false);
    }
  }

  return (
    <form
      className="v-cols v-cols--even"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void send();
      }}
    >
      <section className="v-stack-12" aria-labelledby={whatId}>
        <h2 className="b-h2" id={whatId}>
          {t("report.whatTitle")}
        </h2>
        {result ? (
          <>
            <Proof from={t("report.messageFrom")} text={result.text} />
            <dl className="b-kv v-kv">
              {link ? (
                <>
                  <dt>{t("report.linkFound")}</dt>
                  <dd>
                    <Ev>{displayUrl(link.value)}</Ev>
                  </dd>
                </>
              ) : null}
              {senderFound ? (
                <>
                  <dt>{t("report.senderFound")}</dt>
                  <dd>
                    <EvName value={senderFound.value} />
                  </dd>
                </>
              ) : null}
              <dt>{t("report.answer")}</dt>
              <dd>
                <VerdictPill verdict={result.verdict} label={pick(result.title, locale) || status(`verdict.${result.verdict}`)} />
              </dd>
            </dl>
          </>
        ) : (
          <div className="b-field">
            <label htmlFor={textId}>{t("report.pasteLabel")}</label>
            <textarea
              ref={textRef}
              className={cx("b-textarea", problem === "text" && "is-error")}
              id={textId}
              rows={5}
              maxLength={MAX_TEXT_LENGTH}
              placeholder={t("report.pastePlaceholder")}
              value={text}
              dir="auto"
              aria-invalid={problem === "text" || undefined}
              onChange={(event) => {
                setText(event.target.value);
                if (problem === "text") setProblem(null);
              }}
            />
            {problem === "text" ? (
              <p className="b-hint b-hint--error" role="alert">
                {t("report.textError")}
              </p>
            ) : null}
          </div>
        )}
        <p className="b-hint">{t("report.redaction")}</p>
      </section>

      <div className="v-col v-col--tight">
        <section className="v-stack-12" aria-labelledby={privacyId}>
          <h2 className="b-h2" id={privacyId}>
            {t("report.privacyTitle")}
          </h2>
          <div className="b-spread">
            <div>
              <p className="b-row__title" id={anonLabelId}>
                {t("report.anonymous")}
              </p>
              <p className="b-hint" id={anonHintId}>
                {t("report.anonymousHint")}
              </p>
            </div>
            <Toggle checked={anonymous} onChange={setAnonymous} labelledBy={anonLabelId} describedBy={anonHintId} />
          </div>
          <div className={cx("b-field", anonymous && "v-contact-off")}>
            <label htmlFor={contactId}>{t("report.contactLabel")}</label>
            <input
              className="b-input"
              id={contactId}
              type="text"
              inputMode="email"
              autoComplete="off"
              maxLength={200}
              disabled={anonymous}
              placeholder={anonymous ? t("report.contactOff") : t("report.contactPlaceholder")}
              aria-describedby={contactHintId}
              value={anonymous ? "" : contact}
              dir="auto"
              onChange={(event) => setContact(event.target.value)}
            />
            <p className="b-hint" id={contactHintId}>
              {anonymous ? t("report.contactHintOff") : t("report.contactHintOn")}
            </p>
          </div>
        </section>

        <div className="v-stack-6">
          <CheckRow
            className="v-check-solo"
            checked={consent}
            onChange={(next) => {
              setConsent(next);
              if (next && problem === "consent") setProblem(null);
            }}
          >
            <span>{t("report.consent")}</span>
          </CheckRow>
          {problem === "consent" ? (
            <p className="b-hint b-hint--error" id={consentErrorId} role="alert">
              {t("report.consentError")}
            </p>
          ) : null}
        </div>

        {failure ? (
          <ErrorBanner title={t(`report.error.${failure}Title`)} body={t(`report.error.${failure}Body`)} />
        ) : null}

        <div className="v-stack-10">
          <button className="b-btn b-btn--primary b-btn--lg b-btn--block" type="submit" disabled={sending}>
            {sending ? t("report.sending") : t("report.send")}
          </button>
          <p className="b-hint v-center">{t("report.helps")}</p>
        </div>
      </div>
    </form>
  );
}

function ReportSent({ sent }: { sent: Sent }) {
  const t = useTranslations("verify");
  const locale = useLocale();
  const nextId = useId();
  const [copied, setCopied] = useState(false);
  const { response, confirmedAt } = sent;
  const confirmedTime = formatTime(confirmedAt, locale);
  const reviewed = Boolean(confirmedTime);

  async function copy() {
    try {
      await navigator.clipboard.writeText(response.tracking_code);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="v-col v-single">
      <div className="v-stack-10">
        <SuccessCheck className="b-good">
          <CircleCheck className="b-icon b-icon--lg v-icon-xl" aria-hidden />
        </SuccessCheck>
        <h1 className="b-h1">{t("report.sentTitle")}</h1>
      </div>

      <section className="b-card v-stack-6" aria-label={t("report.trackingLabel")}>
        <div className="b-spread">
          <div>
            <p className="b-label">{t("report.trackingLabel")}</p>
            <p>
              <bdi className="b-code">{response.tracking_code}</bdi>
            </p>
          </div>
          <button className="b-btn v-tap" type="button" onClick={() => void copy()}>
            <Copy className="b-icon" aria-hidden />
            <SwapText text={copied ? t("report.copied") : t("report.copy")} />
          </button>
        </div>
        <p className="b-hint">{t("report.trackingHint")}</p>
      </section>

      {response.report_count && response.case_ref ? (
        <div className="b-banner b-banner--info b-tile--lavender-soft" role="status">
          <Info className="b-icon" aria-hidden />
          <p>
            {t("report.campaignCount", { n: String(response.report_count) })}{" "}
            {reviewed ? t("report.campaignWorking") : t("report.campaignAdded")}
          </p>
        </div>
      ) : null}

      <section className="v-stack-12" aria-labelledby={nextId}>
        <h2 className="b-h2" id={nextId}>
          {t("report.nextTitle")}
        </h2>
        <ol className="b-steps">
          <li className={cx("b-step", reviewed ? "is-done" : "is-active")}>
            <span className="b-step__dot">{reviewed ? <Check className="b-icon" aria-hidden /> : null}</span>
            <div className="b-step__body">
              <p className="b-step__title">{t("report.next.review")}</p>
              <p className="b-step__meta">
                {reviewed && confirmedTime
                  ? isTodayInDubai(confirmedAt)
                    ? t("report.next.doneToday", { time: confirmedTime })
                    : t("report.next.done")
                  : t("report.next.next")}
              </p>
            </div>
          </li>
          <li className={cx("b-step", reviewed ? "is-active" : "is-pending")}>
            <span className="b-step__dot" />
            <div className="b-step__body">
              <p className="b-step__title">{t("report.next.takedown")}</p>
              <p className="b-step__meta">{reviewed ? t("report.next.next") : t("report.next.later")}</p>
            </div>
          </li>
          <li className="b-step is-pending">
            <span className="b-step__dot" />
            <div className="b-step__body">
              <p className="b-step__title">{t("report.next.warn")}</p>
              <p className="b-step__meta">{t("report.next.later")}</p>
            </div>
          </li>
        </ol>
      </section>

      <div className="v-stack-10 v-push">
        <Link className="b-btn b-btn--primary b-btn--lg b-btn--block" href="/verify">
          {t("report.backHome")}
        </Link>
        <Link className="b-btn b-btn--lg b-btn--block" href="/verify/recover">
          {t("seal.getHelp")}
        </Link>
      </div>
    </div>
  );
}
