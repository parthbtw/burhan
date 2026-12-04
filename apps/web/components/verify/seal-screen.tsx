"use client";

import { useId, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, Flag, QrCode } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Ev } from "@/components/shared/evidence";
import { Pill } from "@/components/shared/status";
import { ApiError, apiSend } from "@/lib/client/api";
import { MAX_TEXT_LENGTH, type SealVerifyRequest, type SealVerifyResponse } from "@/lib/contracts";
import {
  detectSealCode,
  formatSealCode,
  formatSealCodeInput,
  normalizeSealCode,
  stripSealLines,
} from "@/lib/seal/code";
import { EvText } from "./evidence-text";
import { FeedbackSheet } from "./feedback-sheet";
import { cx, displayUrl, formatDate, formatTime, pick } from "./format";
import { Reveal, RevealLine } from "./motion";
import { OpenOfficial, SourceLine, websiteOf } from "./official";
import { MessageText, Proof } from "./proof";
import { diffAgainstOriginal } from "./proof-segments";
import { Screen } from "./screen";
import { SealCard } from "./seal-card";
import { useShell } from "./shell";
import { ErrorBanner } from "./states";
import { storageKeys, writeStored, type ReportDraft } from "./storage";
import { useEntity } from "./use-api";
import { VerdictCard } from "./verdict-card";

const ev = (chunks: ReactNode) => <Ev>{chunks}</Ev>;

interface Outcome {
  seal: SealVerifyResponse;
  code: string;
  text: string;
  sender: string;
  // The feedback endpoint needs an id. A seal check has none, so one is made here; it says nothing about the person.
  feedbackId: string;
}

export function SealScreen() {
  const t = useTranslations("verify");
  const { announce } = useShell();
  const locale = useLocale();
  const codeId = useId();
  const codeHintId = useId();
  const codeErrorId = useId();
  const messageId = useId();
  const senderId = useId();
  const codeRef = useRef<HTMLInputElement | null>(null);
  const [code, setCode] = useState("");
  const [message, setMessage] = useState("");
  const [sender, setSender] = useState("");
  const [codeError, setCodeError] = useState(false);
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState<"generic" | "rate" | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  function onCodeChange(value: string) {
    // A whole line such as "Burhan code: 7K4Q-2M9X" can be pasted into the field.
    const detected = detectSealCode(value);
    setCode(detected?.wellFormed ? formatSealCode(detected.code) : formatSealCodeInput(value));
    if (codeError) setCodeError(false);
  }

  function onMessageChange(value: string) {
    setMessage(value);
    if (!code) {
      const detected = detectSealCode(value);
      if (detected?.wellFormed) setCode(formatSealCode(detected.code));
    }
  }

  async function verify() {
    const normalized = normalizeSealCode(code);
    if (!normalized) {
      setCodeError(true);
      codeRef.current?.focus();
      return;
    }
    setSending(true);
    setFailure(null);
    const request: SealVerifyRequest = { code: formatSealCode(normalized) };
    if (message.trim()) request.text = message.trim();
    if (sender.trim()) request.sender = sender.trim();
    try {
      const seal = await apiSend<SealVerifyResponse>("/api/verify/seal", request);
      setOutcome({
        seal,
        code: normalized,
        text: message.trim(),
        sender: sender.trim(),
        feedbackId: `seal-${globalThis.crypto.randomUUID()}`,
      });
      announce(`${pick(seal.title, locale)}. ${pick(seal.message, locale)}`);
    } catch (caught) {
      setFailure(caught instanceof ApiError && caught.code === "RATE_LIMITED" ? "rate" : "generic");
    } finally {
      setSending(false);
    }
  }

  if (outcome) {
    return (
      <Screen
        active="check"
        title={t("titles.sealResult")}
        back={{ onClick: () => setOutcome(null), label: t("back.toSealForm"), deskLabel: t("back.toSeal") }}
      >
        <SealOutcome key={outcome.feedbackId} outcome={outcome} onAgain={() => setOutcome(null)} />
      </Screen>
    );
  }

  return (
    <Screen active="check" title={t("titles.seal")} heading nav back={{ href: "/verify", label: t("back.toHome") }}>
      <form
        className="v-col v-single"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void verify();
        }}
      >
        <p>{t("seal.intro")}</p>

        {failure ? (
          <ErrorBanner title={t(`seal.error.${failure}Title`)} body={t(`seal.error.${failure}Body`)} onRetry={() => void verify()} />
        ) : null}

        <div className="b-field">
          <label htmlFor={codeId}>{t("seal.codeLabel")}</label>
          <input
            ref={codeRef}
            className={cx("b-input b-code", codeError && "is-error")}
            id={codeId}
            type="text"
            inputMode="text"
            autoComplete="off"
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            placeholder="XXXX-XXXX"
            value={code}
            aria-invalid={codeError || undefined}
            aria-describedby={codeError ? `${codeErrorId} ${codeHintId}` : codeHintId}
            onChange={(event) => onCodeChange(event.target.value)}
          />
          {codeError ? (
            <p className="b-hint b-hint--error" id={codeErrorId} role="alert">
              {t("seal.codeError")}
            </p>
          ) : null}
          <p className="b-hint" id={codeHintId}>
            {t.rich("seal.codeHint", { ev })}
          </p>
        </div>

        <div className="b-field">
          <label htmlFor={messageId}>{t("seal.messageLabel")}</label>
          <textarea
            className="b-textarea v-textarea-lg"
            id={messageId}
            rows={5}
            maxLength={MAX_TEXT_LENGTH}
            value={message}
            dir="auto"
            onChange={(event) => onMessageChange(event.target.value)}
          />
        </div>

        <div className="b-field">
          <label htmlFor={senderId}>{t("seal.senderLabel")}</label>
          <input
            className="b-input"
            id={senderId}
            type="text"
            maxLength={100}
            autoComplete="off"
            spellCheck={false}
            value={sender}
            dir="auto"
            onChange={(event) => setSender(event.target.value)}
          />
        </div>

        <button className="b-btn b-btn--primary b-btn--lg b-btn--block" type="submit" disabled={sending}>
          {sending ? t("seal.verifying") : t("seal.verify")}
        </button>

        <button className="b-action v-disabled-action" type="button" disabled>
          <QrCode className="b-icon" aria-hidden />
          <span className="v-disabled-action__body">
            <span className="b-muted">{t("seal.qr")}</span>
            <span className="b-pill b-pill--plain">{t("seal.qrLater")}</span>
          </span>
        </button>
      </form>
    </Screen>
  );
}

function SealOutcome({ outcome, onAgain }: { outcome: Outcome; onAgain: () => void }) {
  const t = useTranslations("verify");
  const locale = useLocale();
  const router = useRouter();
  const compareId = useId();
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const { seal, code, text, sender } = outcome;
  const entity = useEntity(seal.entity?.slug);
  const website = websiteOf(entity.data);
  const host = website ? displayUrl(website.value) : null;
  const result = seal.result;
  const scamLike = result === "text_mismatch" || result === "sender_mismatch" || result === "no_seal_gov_claim";
  const diff = useMemo(() => {
    if (result !== "text_mismatch" || !text || !seal.original_text) return null;
    const original = stripSealLines(seal.original_text);
    // The Burhan code line is the one part both messages share, so it is never marked.
    const line = detectSealCode(text);
    if (!line) return diffAgainstOriginal(text, original);
    return [
      ...diffAgainstOriginal(text.slice(0, line.start), original),
      { text: text.slice(line.start, line.end), differs: false },
      ...diffAgainstOriginal(text.slice(line.end), original),
    ];
  }, [result, text, seal.original_text]);
  const issuedDate = formatDate(seal.issued_at, locale);
  const issuedTime = formatTime(seal.issued_at, locale);

  function report() {
    if (text) writeStored(storageKeys.reportDraft, { text } satisfies ReportDraft);
    router.push("/verify/report");
  }

  const reportButton = (primary: boolean) => (
    <button className={cx("b-btn b-btn--lg b-btn--block", primary && "b-btn--primary")} type="button" onClick={report}>
      {primary ? <Flag className="b-icon" aria-hidden /> : null}
      {t("result.report")}
    </button>
  );

  const official = website ? (
    <section className="b-card v-official" aria-label={t("seal.officialChannel")}>
      <div className="v-grow">
        <h2 className="b-h3 v-desk-only">{t("seal.officialChannel")}</h2>
        <p className="v-desk-only">
          <Ev>{host}</Ev>
        </p>
        <SourceLine lead={t("seal.officialWebsite")} verifiedAt={website.verifiedAt} sourceUrl={website.sourceUrl} />
      </div>
      <OpenOfficial
        value={website.value}
        className={cx("b-btn--lg v-official__open", result === "expired" || result === "revoked" ? "b-btn--primary" : null)}
      />
    </section>
  ) : null;

  const feedback = (
    <p className="v-center">
      <button className="b-hint v-quiet v-linkbtn" type="button" onClick={() => setFeedbackOpen(true)}>
        {t("feedback.title")}
      </button>
    </p>
  );

  const original = (label: string) =>
    seal.original_text ? (
      <div className="b-sealed">
        <span className="b-proof__from">{label}</span>
        <MessageText text={seal.original_text} />
      </div>
    ) : null;

  return (
    <>
      <Reveal className={cx("v-cols", result === "valid_match" && "v-cols--even")}>
        <div className="v-col v-col--tight">
          <RevealLine order={1}>
            <VerdictCard
              verdict={seal.verdict}
              title={pick(seal.title, locale)}
              summary={pick(seal.message, locale)}
              confidence="high"
            />
          </RevealLine>

          {result === "text_mismatch" ? (
            <RevealLine order={2}>
              <p>{t("seal.mismatchBody")}</p>
            </RevealLine>
          ) : null}
          {result === "sender_mismatch" ? (
            <RevealLine order={2}>
              <p>{t("seal.senderMismatchBody")}</p>
            </RevealLine>
          ) : null}

          {result !== "no_seal_gov_claim" && result !== "text_mismatch" ? (
            <RevealLine order={2}>
              <SealCard
                code={code}
                seal={seal}
                entity={entity.data}
                senderGiven={Boolean(sender)}
                textGiven={Boolean(text)}
                phoneCompact
              />
            </RevealLine>
          ) : null}

          {result === "expired" ? (
            <RevealLine order={3}>
              <p>{host ? t.rich("seal.expiredBody", { ev, address: host }) : t("seal.expiredBodyPlain")}</p>
            </RevealLine>
          ) : null}
          {result === "revoked" ? (
            <RevealLine order={3}>
              <p>{t("seal.revokedBody")}</p>
            </RevealLine>
          ) : null}
          {result === "unknown" ? (
            <RevealLine order={3}>
              <div className="v-stack-8">
                <p>{t("seal.unknownBody1")}</p>
                <p>{t("seal.unknownBody2")}</p>
              </div>
            </RevealLine>
          ) : null}
        </div>

        <div className="v-col v-col--tight">
          {result === "valid_match" && seal.original_text ? (
            <RevealLine order={3}>
              <section className="v-stack-12" aria-labelledby={compareId}>
                <div className="b-spread v-wrap">
                  <h2 className="b-h2" id={compareId}>
                    {t("seal.compareTitle")}
                  </h2>
                  {text ? (
                    <Pill tone="ok" icon={Check}>
                      {t("seal.theyMatch")}
                    </Pill>
                  ) : null}
                </div>
                <div className={cx("v-stack-12", text && "v-compare")}>
                  <div className="v-stack-6">
                    {original(t("seal.fromDepartment"))}
                    {issuedDate && issuedTime ? (
                      <p className="b-source v-desk-only">{t("seal.issuedAt", { date: issuedDate, time: issuedTime })}</p>
                    ) : null}
                  </div>
                  {text ? (
                    <div className="v-stack-6">
                      <Proof from={t("seal.youPasted")} text={text} />
                      <p className="b-source v-desk-only">{t("seal.notKept")}</p>
                    </div>
                  ) : null}
                </div>
                <p className={cx("b-hint", text && "v-desk-only")}>{text ? t("seal.compareHint") : t("seal.compareYourself")}</p>
              </section>
            </RevealLine>
          ) : null}

          {result === "valid_code_only" && seal.original_text ? (
            <RevealLine order={3}>
              <section className="v-stack-12" aria-labelledby={compareId}>
                <h2 className="b-h2" id={compareId}>
                  {t("seal.compareTitle")}
                </h2>
                {original(t("seal.fromDepartment"))}
                <p className="b-hint">{t("seal.compareYourself")}</p>
              </section>
            </RevealLine>
          ) : null}

          {result === "text_mismatch" ? (
            <RevealLine order={3}>
              <section className="v-stack-12" aria-label={t("seal.compareTitle")}>
                {original(t("seal.belongsTo"))}
                {text ? (
                  <div className="b-proof">
                    <span className="b-proof__from">{t("seal.youPasted")}</span>
                    <div className="v-proof-text" dir="auto">
                      {(diff ?? [{ text, differs: false }]).map((part, index) =>
                        part.differs ? (
                          <mark key={index} className="b-mark v-mark">
                            {part.text}
                          </mark>
                        ) : (
                          <EvText key={index} text={part.text} />
                        ),
                      )}
                    </div>
                  </div>
                ) : null}
                {diff ? <p className="b-hint">{t("seal.markedHint")}</p> : null}
              </section>
            </RevealLine>
          ) : null}

          {result === "sender_mismatch" && seal.original_text ? (
            <RevealLine order={3}>{original(t("seal.belongsTo"))}</RevealLine>
          ) : null}

          {result === "no_seal_gov_claim" && text ? (
            <RevealLine order={3}>
              <div className="v-stack-8">
                <Proof from={t("seal.youPasted")} text={text} />
                <p className="b-hint">{t("seal.noCodeHint")}</p>
              </div>
            </RevealLine>
          ) : null}

          <RevealLine order={4}>
            <div className="v-stack-10">
              {result === "valid_match" || result === "valid_code_only" ? official : null}
              {result === "expired" || result === "revoked" ? (
                <>
                  {official}
                  {reportButton(!official)}
                </>
              ) : null}
              {result === "unknown" ? (
                <>
                  <button className="b-btn b-btn--primary b-btn--lg b-btn--block" type="button" onClick={onAgain}>
                    {t("seal.tryAgain")}
                  </button>
                  {reportButton(false)}
                </>
              ) : null}
              {scamLike ? (
                <>
                  {reportButton(true)}
                  {result === "no_seal_gov_claim" ? (
                    <Link className="b-btn b-btn--lg b-btn--block" href="/verify/recover">
                      {t("seal.getHelp")}
                    </Link>
                  ) : (
                    <>
                      <Link className="b-btn b-btn--lg b-btn--block" href="/verify/recover?tab=clicked">
                        {t("result.clicked")}
                      </Link>
                      <Link className="b-btn b-btn--lg b-btn--block" href="/verify/recover?tab=paid">
                        {t("result.paid")}
                      </Link>
                    </>
                  )}
                </>
              ) : null}
              {feedback}
            </div>
          </RevealLine>
        </div>
      </Reveal>

      <FeedbackSheet
        open={feedbackOpen}
        onOpenChange={setFeedbackOpen}
        checkId={outcome.feedbackId}
        verdict={seal.verdict}
        text={text || null}
      />
    </>
  );
}
