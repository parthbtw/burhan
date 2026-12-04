"use client";

import { useId, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BookOpenCheck, ChevronRight, Megaphone, MessageCircle, Stamp, type LucideIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { VerdictPill } from "@/components/shared/status";
import { useLive } from "@/lib/client/api";
import { MAX_TEXT_LENGTH, type InputType, type PublicAlert, type Verdict } from "@/lib/contracts";
import { INPUT_TYPES } from "./check-screen";
import { EvText } from "./evidence-text";
import { cx, formatDate, formatTime, pick } from "./format";
import { PrivacyLine, Screen } from "./screen";
import { Sheet, SheetClose, SheetDescription, SheetTitle } from "./sheet";
import { storageKeys, writeStored, type CheckDraft } from "./storage";

// Each action row is one pastel tile (D-31), with its icon on a white dot.
const ACTIONS: Array<{ key: "seal" | "ask" | "directory"; href: string; icon: LucideIcon; tile: string }> = [
  { key: "seal", href: "/verify/seal", icon: Stamp, tile: "b-tile--lavender" },
  { key: "ask", href: "/verify/ask", icon: MessageCircle, tile: "b-tile--mint" },
  { key: "directory", href: "/verify/directory", icon: BookOpenCheck, tile: "b-tile--butter" },
];

const ANSWERS: Verdict[] = ["verified_official", "suspicious", "confirmed_fake", "not_verified"];

export function HomeScreen() {
  const t = useTranslations("verify");
  const status = useTranslations("status");
  const locale = useLocale();
  const router = useRouter();
  const titleId = useId();
  const pasteId = useId();
  const answersId = useId();
  const [text, setText] = useState("");
  const [type, setType] = useState<InputType | null>(null);
  const [warningOpen, setWarningOpen] = useState(false);

  // The newest published public warning. The list is refetched when the demo store changes.
  const alerts = useLive<{ alerts: PublicAlert[] }>("/api/alerts");
  const alert = useMemo(() => {
    const list = alerts.data?.alerts ?? [];
    return [...list].sort((a, b) => b.published_at.localeCompare(a.published_at))[0] ?? null;
  }, [alerts.data]);

  function go(nextType: InputType | null = type) {
    if (text.trim()) {
      writeStored(storageKeys.draft, {
        text,
        input_type: nextType ?? undefined,
        autostart: true,
      } satisfies CheckDraft);
      router.push("/verify/check");
      return;
    }
    router.push(nextType ? `/verify/check?new=1&type=${nextType}` : "/verify/check");
  }

  // With nothing pasted, a chip is a shortcut into the check screen. With a message pasted, it says what it is.
  function onChip(value: InputType) {
    if (text.trim()) setType(type === value ? null : value);
    else go(value);
  }

  const chips = (
    <div className="b-chips" role="group" aria-label={t("home.chipsLabel")}>
      {INPUT_TYPES.map((value) => (
        <button
          key={value}
          className={cx("b-chip", type === value && "is-selected")}
          type="button"
          aria-pressed={type === value}
          onClick={() => onChip(value)}
        >
          {t(`types.${value}`)}
        </button>
      ))}
    </div>
  );

  const alertTitle = alert ? pick(alert.title, locale) : "";
  const alertBody = alert ? pick(alert.body, locale) : "";
  const publishedDate = alert ? formatDate(alert.published_at, locale) : null;
  const publishedTime = alert ? formatTime(alert.published_at, locale) : null;

  return (
    <Screen active="home" mainClassName="v-main--home">
      <div className={cx("v-home", alert && "has-banner")}>
        {alert ? (
          <aside className="b-banner b-tile--blush-soft v-home__banner" aria-label={t("home.warningLabel")}>
            <Megaphone className="b-icon b-icon--dir" aria-hidden />
            <div className="v-grow">
              <p className="b-small">{t("home.warningLabel")}</p>
              <p className="b-h3">{alertTitle}</p>
              <p className="b-row__sub v-banner-sub v-clamp-2">
                <EvText text={alertBody} />
              </p>
            </div>
            <button
              className="v-banner-link"
              type="button"
              aria-haspopup="dialog"
              aria-label={t("home.readWarning", { title: alertTitle })}
              onClick={() => setWarningOpen(true)}
            >
              {t("home.read")}
              <ChevronRight className="b-icon b-icon--dir v-icon-md" aria-hidden />
            </button>
          </aside>
        ) : null}

        <form
          className="b-stack v-home__main"
          aria-labelledby={titleId}
          onSubmit={(event) => {
            event.preventDefault();
            go();
          }}
        >
          <div>
            <h1 className="b-h1" id={titleId}>
              <label htmlFor={pasteId}>{t("home.title")}</label>
            </h1>
            <p className="b-lead v-desk-only">{t("home.lead")}</p>
          </div>
          <textarea
            className="b-textarea v-textarea-md v-home-paste"
            id={pasteId}
            rows={3}
            maxLength={MAX_TEXT_LENGTH}
            placeholder={t("home.placeholder")}
            value={text}
            dir="auto"
            onChange={(event) => setText(event.target.value)}
          />
          <div className="v-desk-only">{chips}</div>
          <div className="b-row-gap v-home-go">
            <button className="b-btn b-btn--primary b-btn--lg b-btn--block v-home-check" type="submit">
              {t("home.check")}
            </button>
            <PrivacyLine className="v-desk-only" />
          </div>
          <div className="v-phone-only">{chips}</div>
        </form>

        <nav className="v-stack-8 v-home__more" aria-label={t("home.moreLabel")}>
          {ACTIONS.map(({ key, href, icon: Icon, tile }) => (
            <Link key={key} className={cx("b-action", tile)} href={href}>
              <span className="b-icon-dot">
                <Icon className="b-icon" aria-hidden />
              </span>
              <span>
                <span className="b-row__title v-block">{t(`home.actions.${key}`)}</span>
                <span className="b-row__sub v-block v-desk-only">{t(`home.actions.${key}Sub`)}</span>
              </span>
              <ChevronRight className="b-icon b-icon--dir b-action__chev" aria-hidden />
            </Link>
          ))}
        </nav>
      </div>

      <section className="b-card b-stack v-desk-only" aria-labelledby={answersId}>
        <h2 className="b-h3" id={answersId}>
          {t("home.answersTitle")}
        </h2>
        <div className="v-answers">
          {ANSWERS.map((verdict) => (
            <div key={verdict} className="v-stack-6">
              <div>
                <VerdictPill verdict={verdict} label={status(`verdict.${verdict}`)} />
              </div>
              <p className="b-row__sub">{t(`home.answers.${verdict}`)}</p>
            </div>
          ))}
        </div>
      </section>

      <PrivacyLine className="v-push v-phone-only" />

      <Sheet open={warningOpen} onOpenChange={setWarningOpen}>
        {alert ? (
          <>
            <div className="v-stack-8">
              <p className="b-small">{t("home.warningLabel")}</p>
              <SheetTitle className="b-h2">{alertTitle}</SheetTitle>
              <SheetDescription>
                <EvText text={alertBody} />
              </SheetDescription>
            </div>
            {publishedDate && publishedTime ? (
              <p className="b-source">{t("home.published", { date: publishedDate, time: publishedTime })}</p>
            ) : null}
            <SheetClose className="b-btn b-btn--lg b-btn--block">{t("sheet.close")}</SheetClose>
          </>
        ) : null}
      </Sheet>
    </Screen>
  );
}
