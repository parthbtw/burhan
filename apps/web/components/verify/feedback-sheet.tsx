"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { apiSend } from "@/lib/client/api";
import type { FeedbackRequest, FeedbackResponse, Verdict } from "@/lib/contracts";
import { cx } from "./format";
import { CheckRow } from "./motion";
import { Sheet, SheetClose, SheetDescription, SheetTitle } from "./sheet";
import { useShell } from "./shell";
import { ErrorBanner } from "./states";

type Choice = FeedbackRequest["choice"];
const CHOICES: Choice[] = ["genuine", "scam", "other"];

// "Was this wrong?" (design V15). It sends the verdict, the choice and the note. The checked text is
// sent only when the person ticks the box. No name, number, or contact details are asked for.
export function FeedbackSheet({
  open,
  onOpenChange,
  checkId,
  verdict,
  text,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  checkId: string;
  verdict: Verdict;
  // The checked text, when there is one to offer for review.
  text: string | null;
}) {
  const t = useTranslations("verify.feedback");
  const { toast } = useShell();
  const groupName = useId();
  const noteId = useId();
  const leadId = useId();
  // Start on the correction a person most likely means: the opposite of the verdict shown.
  const [choice, setChoice] = useState<Choice>(
    verdict === "confirmed_fake" || verdict === "suspicious" ? "genuine" : "scam",
  );
  const [note, setNote] = useState("");
  const [includeText, setIncludeText] = useState(false);
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);

  async function send() {
    setSending(true);
    setFailed(false);
    const body: FeedbackRequest = { check_id: checkId, verdict, choice };
    const trimmed = note.trim();
    if (trimmed) body.note = trimmed;
    if (includeText && text && text.trim()) body.text = text.trim();
    try {
      await apiSend<FeedbackResponse>("/api/verify/feedback", body);
      onOpenChange(false);
      toast(t("sent"));
      setNote("");
      setIncludeText(false);
    } catch {
      setFailed(true);
    } finally {
      setSending(false);
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetTitle className="b-h2">{t("title")}</SheetTitle>
      <SheetDescription id={leadId}>{t("lead")}</SheetDescription>

      <div className="v-stack-8" role="radiogroup" aria-labelledby={leadId}>
        {CHOICES.map((value) => (
          <label key={value} className={cx("b-action v-choice", choice === value && "is-selected")}>
            <input
              type="radio"
              name={groupName}
              value={value}
              checked={choice === value}
              onChange={() => setChoice(value)}
            />
            <span className={cx(choice === value && "b-row__title")}>{t(`choice.${value}`)}</span>
          </label>
        ))}
      </div>

      <div className="b-field">
        <label htmlFor={noteId}>{t("noteLabel")}</label>
        <textarea
          className="b-textarea v-textarea-sm"
          id={noteId}
          rows={2}
          maxLength={500}
          placeholder={t("notePlaceholder")}
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
      </div>

      {text ? (
        <CheckRow className="v-check-solo" checked={includeText} onChange={setIncludeText}>
          <span>{t("includeText")}</span>
        </CheckRow>
      ) : null}

      <p className="b-hint">{includeText && text ? t("privacyWithText") : t("privacy")}</p>

      {failed ? <ErrorBanner title={t("failedTitle")} body={t("failedBody")} /> : null}

      <div className="v-stack-6">
        <button className="b-btn b-btn--primary b-btn--lg b-btn--block" type="button" disabled={sending} onClick={send}>
          {sending ? t("sending") : t("send")}
        </button>
        <SheetClose className="b-btn b-btn--ghost b-btn--block v-tap">{t("cancel")}</SheetClose>
      </div>
    </Sheet>
  );
}
