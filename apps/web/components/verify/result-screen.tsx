"use client";

import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { ChevronRight, Flag, Info, MessageCircle, OctagonAlert, Search, Stamp, TriangleAlert } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Ev } from "@/components/shared/evidence";
import { Pill } from "@/components/shared/status";
import type { CheckResult, Highlight } from "@/lib/contracts";
import { detectSealCode } from "@/lib/seal/code";
import { EvText, looksLikeEvidence } from "./evidence-text";
import { FeedbackSheet } from "./feedback-sheet";
import { displayUrl, formatDate, formatTime, isTodayInDubai, pick } from "./format";
import { Reveal, RevealLine } from "./motion";
import { ChannelCard, OfficialCard, websiteOf } from "./official";
import { Proof } from "./proof";
import { isHigh, placeHighlights } from "./proof-segments";
import { Screen } from "./screen";
import { SealCard } from "./seal-card";
import { Sheet, SheetClose, SheetDescription, SheetTitle } from "./sheet";
import { useShell } from "./shell";
import { EmptyState, ResultSkeleton } from "./states";
import { storageKeys, useStoredJson, useStoredResult, type CheckDraft } from "./storage";
import { useEntity } from "./use-api";
import { VerdictCard } from "./verdict-card";

const ev = (chunks: ReactNode) => <Ev>{chunks}</Ev>;

export function ResultScreen({ id }: { id: string }) {
  const t = useTranslations("verify");
  const stored = useStoredResult(id);
  const back = { href: "/verify/check", label: t("back.toCheck"), deskLabel: t("back.toCheckShort") };

  if (stored.status === "loading") {
    return (
      <Screen active="check" title={t("titles.result")} back={back} busy>
        <p className="b-label" role="status">
          {t("states.loadingResult")}
        </p>
        <div className="v-col v-single" aria-hidden="true">
          <ResultSkeleton />
        </div>
      </Screen>
    );
  }

  if (stored.status === "missing") {
    return (
      <Screen active="check" title={t("titles.result")} back={back}>
        <div className="v-single">
          <EmptyState
            title={t("result.missingTitle")}
            body={t("result.missingBody")}
            action={
              <Link className="b-btn b-btn--primary v-tap" href="/verify/check?new=1">
                {t("result.checkMessage")}
              </Link>
            }
          />
        </div>
      </Screen>
    );
  }

  return (
    <Screen active="check" title={t("titles.result")} back={back}>
      <ResultView key={stored.value.check_id} result={stored.value} />
    </Screen>
  );
}

function ResultView({ result }: { result: CheckResult }) {
  const t = useTranslations("verify");
  const locale = useLocale();
  const { announce } = useShell();
  const signsId = useId();
  const sureId = useId();
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);

  const title = pick(result.title, locale);
  const summary = pick(result.summary, locale);
  const { verdict, highlights } = result;
  const risky = verdict === "confirmed_fake" || verdict === "suspicious";
  const checkQuery = `check=${encodeURIComponent(result.check_id)}`;

  // The verdict is spoken once when it arrives; the card itself stays a normal heading.
  useEffect(() => {
    announce(`${title}. ${summary}`);
  }, [announce, title, summary]);

  // Warning signs are listed in the order they appear in the message.
  const ordered = useMemo(() => {
    const starts = new Map(placeHighlights(result.text, highlights).map((placed) => [placed.index, placed.start]));
    return highlights
      .map((highlight, index) => ({ highlight, index, start: starts.get(index) ?? Number.MAX_SAFE_INTEGER }))
      .sort((a, b) => a.start - b.start || a.index - b.index);
  }, [result.text, highlights]);

  const draft = useStoredJson<CheckDraft>(storageKeys.draft);
  const senderGiven =
    draft.status === "found" && draft.value.text === result.text && Boolean(draft.value.claimed_sender?.trim());
  const sealEntity = useEntity(result.seal?.entity?.slug);
  const sealCode = result.seal ? detectSealCode(result.text)?.code ?? null : null;
  const sealValid = result.seal?.result === "valid_match" || result.seal?.result === "valid_code_only";
  const sealWebsite = sealValid ? websiteOf(sealEntity.data) : null;

  const open = (index: number) => {
    setOpenIndex(index);
    setSheetOpen(true);
  };
  const active = openIndex === null ? null : highlights[openIndex] ?? null;
  const confirmedTime = formatTime(result.confirmed_at, locale);
  const confirmedDate = formatDate(result.confirmed_at, locale);

  return (
    <>
      <Reveal className="v-cols">
        <div className="v-col">
          <RevealLine order={1}>
            <div className="v-stack-8">
              <VerdictCard verdict={verdict} title={title} summary={summary} confidence={result.confidence} />
              {verdict === "confirmed_fake" && (confirmedTime || result.case_ref) ? (
                <p className="b-hint">
                  {confirmedTime && confirmedDate
                    ? isTodayInDubai(result.confirmed_at)
                      ? t("result.confirmedToday", { time: confirmedTime })
                      : t("result.confirmedOn", { date: confirmedDate, time: confirmedTime })
                    : null}
                  {confirmedTime && result.case_ref ? <br className="v-phone-only" /> : null}
                  {confirmedTime && result.case_ref ? " " : null}
                  {result.case_ref ? t.rich("result.caseRef", { ev, ref: result.case_ref }) : null}
                </p>
              ) : null}
            </div>
          </RevealLine>

          {verdict === "verified_official" && result.seal && sealCode && sealValid ? (
            <RevealLine order={2}>
              <SealCard
                code={sealCode}
                seal={result.seal}
                entity={sealEntity.data}
                senderGiven={senderGiven}
                textGiven
              />
            </RevealLine>
          ) : null}

          <RevealLine order={2}>
            <section
              className="v-stack-8"
              aria-label={highlights.length > 0 ? t("result.proofLabelMarked") : t("result.proofLabel")}
            >
              <Proof
                from={t(`proofFrom.${result.input_type}`)}
                text={result.text}
                highlights={highlights}
                openIndex={sheetOpen ? openIndex : null}
                onOpen={open}
                markLabel={(index) => `${t(`signs.${highlights[index].category}`)}: ${highlights[index].text}`}
              />
              {verdict === "verified_official" && highlights.length === 0 ? (
                <p className="b-hint">{result.seal && sealValid ? t("result.verifiedSealHint") : t("result.verifiedHint")}</p>
              ) : null}
            </section>
          </RevealLine>

          {highlights.length > 0 ? (
            <RevealLine order={3}>
              <section className="v-stack-8" aria-labelledby={signsId}>
                <div className="b-spread v-baseline">
                  <h2 className="b-h2" id={signsId}>
                    {t("result.signsFound", { count: highlights.length, n: String(highlights.length) })}
                  </h2>
                  <p className="b-small">
                    <span className="v-phone-only">{t("result.tapOne")}</span>
                    <span className="v-desk-only">{t("result.selectOne")}</span>
                  </p>
                </div>
                <div className="b-list">
                  {ordered.map(({ highlight, index }) => (
                    <SignRow key={index} highlight={highlight} onOpen={() => open(index)} />
                  ))}
                </div>
              </section>
            </RevealLine>
          ) : verdict === "not_verified" ? (
            <RevealLine order={3}>
              <section className="v-stack-8" aria-labelledby={signsId}>
                <h2 className="b-h2" id={signsId}>
                  {t("result.noSigns")}
                </h2>
                <p>{t("result.noSignsBody")}</p>
              </section>
            </RevealLine>
          ) : null}
        </div>

        <div className="v-col v-col--tight">
          {result.official_alternative ? (
            <RevealLine order={4}>
              <OfficialCard
                alternative={result.official_alternative}
                heading={verdict === "verified_official" ? t("result.officialChannel") : t("result.goReal")}
              />
            </RevealLine>
          ) : verdict === "verified_official" && sealEntity.data && sealWebsite ? (
            // A sealed message names its issuer: show that entity's verified website from the Registry.
            <RevealLine order={4}>
              <ChannelCard
                heading={t("result.officialChannel")}
                title={pick(sealEntity.data.name, locale)}
                value={sealWebsite.value}
                isWebsite
                isPlaceholder={false}
                sourceUrl={sealWebsite.sourceUrl}
                verifiedAt={sealWebsite.verifiedAt}
              />
            </RevealLine>
          ) : null}

          {verdict === "not_verified" ? (
            <RevealLine order={4}>
              <section className="b-card v-stack-12" aria-labelledby={sureId}>
                <div>
                  <h2 className="b-h2" id={sureId}>
                    {t("result.sureTitle")}
                  </h2>
                  <p className="b-muted">{t("result.sureBody")}</p>
                </div>
                <div className="v-stack-8">
                  <Link className="b-action" href="/verify/directory">
                    <Search className="b-icon" aria-hidden />
                    <span>
                      <span className="b-row__title v-block">{t("result.sureDirectory")}</span>
                      <span className="b-row__sub v-block">{t("result.sureDirectorySub")}</span>
                    </span>
                    <ChevronRight className="b-icon b-icon--dir b-action__chev" aria-hidden />
                  </Link>
                  <Link className="b-action" href="/verify/seal">
                    <Stamp className="b-icon" aria-hidden />
                    <span>
                      <span className="b-row__title v-block">{t("result.sureSeal")}</span>
                      <span className="b-row__sub v-block">{t("result.sureSealSub")}</span>
                    </span>
                    <ChevronRight className="b-icon b-icon--dir b-action__chev" aria-hidden />
                  </Link>
                </div>
              </section>
            </RevealLine>
          ) : null}

          {risky ? (
            <RevealLine order={5}>
              <div className="b-banner b-banner--info">
                <Info className="b-icon" aria-hidden />
                <p>
                  {verdict === "confirmed_fake" && result.report_count
                    ? t("result.reportedCount", { count: result.report_count, n: String(result.report_count) })
                    : verdict === "confirmed_fake"
                      ? t("result.reportHelps")
                      : t("result.notReviewed")}
                </p>
              </div>
            </RevealLine>
          ) : null}

          <RevealLine order={6}>
            <div className="v-stack-8">
              {risky ? (
                <Link className="b-btn b-btn--primary b-btn--lg b-btn--block" href={`/verify/report?${checkQuery}`}>
                  <Flag className="b-icon" aria-hidden />
                  {t("result.report")}
                </Link>
              ) : null}
              {verdict !== "verified_official" ? (
                <Link className="b-btn b-btn--lg b-btn--block" href={`/verify/ask?${checkQuery}`}>
                  <MessageCircle className="b-icon" aria-hidden />
                  {t("result.ask")}
                </Link>
              ) : null}
              {risky ? (
                <div className="v-pair">
                  <Link className="b-btn v-btn-wrap" href={`/verify/recover?tab=clicked&${checkQuery}`}>
                    {t("result.clicked")}
                  </Link>
                  <Link className="b-btn v-btn-wrap" href={`/verify/recover?tab=paid&${checkQuery}`}>
                    {t("result.paid")}
                  </Link>
                </div>
              ) : (
                <Link className="b-btn b-btn--ghost b-btn--lg b-btn--block" href="/verify/check?new=1">
                  {t("result.checkAnother")}
                </Link>
              )}
              <p className="v-center">
                <button className="b-hint v-quiet v-linkbtn" type="button" onClick={() => setFeedbackOpen(true)}>
                  {t("feedback.title")}
                </button>
              </p>
            </div>
          </RevealLine>
        </div>
      </Reveal>

      <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
        {active ? <HighlightSheetBody highlight={active} result={result} /> : null}
      </Sheet>

      <FeedbackSheet
        open={feedbackOpen}
        onOpenChange={setFeedbackOpen}
        checkId={result.check_id}
        verdict={verdict}
        text={result.text}
      />
    </>
  );
}

function SeverityPill({ highlight, long = false }: { highlight: Highlight; long?: boolean }) {
  const t = useTranslations("verify.signs");
  const high = isHigh(highlight.severity);
  return (
    <Pill tone={high ? "danger" : "warn"} icon={high ? OctagonAlert : TriangleAlert}>
      {long ? (high ? t("seriousLong") : t("warningLong")) : high ? t("serious") : t("warning")}
    </Pill>
  );
}

function SignRow({ highlight, onOpen }: { highlight: Highlight; onOpen: () => void }) {
  const t = useTranslations("verify.signs");
  const locale = useLocale();
  return (
    <button className="b-row v-row-col" type="button" aria-haspopup="dialog" onClick={onOpen}>
      <span className="b-spread">
        <span className="b-row__title">{t(highlight.category)}</span>
        <SeverityPill highlight={highlight} />
      </span>
      <span className="b-row__sub v-block">
        <EvText text={pick(highlight.explanation, locale)} />
      </span>
    </button>
  );
}

// The explanation sheet (design V05): category, one sentence, the quoted fragment, Close.
function HighlightSheetBody({ highlight, result }: { highlight: Highlight; result: CheckResult }) {
  const t = useTranslations("verify");
  const locale = useLocale();
  const explanation = pick(highlight.explanation, locale);
  const alternative = result.official_alternative;
  const officialHost =
    highlight.category === "lookalike_domain" && alternative && !alternative.is_placeholder
      ? displayUrl(alternative.value)
      : null;
  const linkLike =
    highlight.category === "lookalike_domain" ||
    highlight.category === "suspicious_link" ||
    highlight.category === "shortened_link" ||
    looksLikeEvidence(highlight.text);

  return (
    <>
      <div className="v-stack-8">
        <div>
          <SeverityPill highlight={highlight} long />
        </div>
        <SheetTitle className="b-h2">{t(`signs.${highlight.category}`)}</SheetTitle>
        <SheetDescription>
          <EvText text={explanation} />
        </SheetDescription>
      </div>
      {highlight.text ? (
        <p className="b-well">
          <span className="b-muted">{t("sheet.inYourMessage")}</span>{" "}
          {linkLike ? <Ev>{highlight.text}</Ev> : <bdi dir="auto">{highlight.text}</bdi>}
        </p>
      ) : null}
      {officialHost && !explanation.includes(officialHost) ? (
        <p>{t.rich("sheet.officialAddress", { ev, address: officialHost })}</p>
      ) : null}
      <SheetClose className="b-btn b-btn--lg b-btn--block">{t("sheet.close")}</SheetClose>
    </>
  );
}
