"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft, BookOpenCheck, House, Lock, MessageCircle, ScanSearch, type LucideIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { LanguageToggle } from "@/components/shared/language-toggle";
import { BurhanLogo } from "@/components/shared/logo";
import { cx } from "./format";

export type NavKey = "home" | "check" | "ask" | "directory";

const NAV: Array<{ key: NavKey; href: string; icon: LucideIcon }> = [
  { key: "home", href: "/verify", icon: House },
  { key: "check", href: "/verify/check", icon: ScanSearch },
  { key: "ask", href: "/verify/ask", icon: MessageCircle },
  { key: "directory", href: "/verify/directory", icon: BookOpenCheck },
];

export interface BackTarget {
  // A link target, or a handler when "back" only changes the state of the same screen.
  href?: string;
  onClick?: () => void;
  // Spoken label for the phone arrow button.
  label: string;
  // Visible label for the laptop back link. Defaults to the spoken label.
  deskLabel?: string;
}

interface ScreenProps {
  // The navigation item this screen belongs to.
  active: NavKey;
  // Title in the phone top bar. Without it the bar shows the Burhan wordmark.
  title?: string;
  // Inner screens replace the wordmark with a back arrow and hide the bottom navigation.
  back?: BackTarget;
  // Keeps the bottom navigation on an inner screen (the seal check and the entity page have both).
  nav?: boolean;
  // Shows the title as the page heading: visible on a laptop, read out on a phone (where the top bar shows it).
  // Leave it off when the screen draws its own h1.
  heading?: boolean;
  mainClassName?: string;
  busy?: boolean;
  children: ReactNode;
}

function BackControl({ back, className, children }: { back: BackTarget; className: string; children: ReactNode }) {
  if (back.href) {
    return (
      <Link className={className} href={back.href} aria-label={back.label}>
        {children}
      </Link>
    );
  }
  return (
    <button className={className} type="button" onClick={back.onClick} aria-label={back.label}>
      {children}
    </button>
  );
}

// The Verify shell of DESIGN.md section 4. Under 1024px: phone top bar, content, bottom navigation.
// From 1024px: one top bar with the navigation links and a centred 1120px page.
export function Screen({ active, title, back, nav, heading, mainClassName, busy, children }: ScreenProps) {
  const t = useTranslations("verify");
  const common = useTranslations("common");

  return (
    <>
      <header className="b-vtop v-top v-phone-only">
        <div className="b-vtop__title">
          {back ? (
            <BackControl back={back} className="b-btn b-btn--ghost v-back">
              <ArrowLeft className="b-icon b-icon--dir" aria-hidden />
            </BackControl>
          ) : (
            <BurhanLogo />
          )}
          <span className="v-top__text">{title ?? common("appName")}</span>
        </div>
        <LanguageToggle className="b-btn b-btn--ghost v-lang" />
      </header>

      <header className="b-vtop v-top v-desk-only">
        <div className="v-topbar">
          <div className="b-vtop__title">
            <BurhanLogo />
            {common("appName")}
          </div>
          <nav className="v-topnav" aria-label={t("nav.label")}>
            {NAV.map(({ key, href, icon: Icon }) => (
              <Link
                key={key}
                className={cx("b-nav__item", key === active && "is-active")}
                href={href}
                aria-current={key === active ? "page" : undefined}
              >
                <Icon className="b-icon" aria-hidden />
                {t(`nav.${key}`)}
              </Link>
            ))}
          </nav>
          <span className="b-top__spacer" />
          <LanguageToggle className="b-btn b-btn--ghost v-lang" />
        </div>
      </header>

      <main id="v-main" className={cx("b-vmain v-main", mainClassName)} aria-busy={busy || undefined}>
        {back ? (
          <div className="v-desk-only">
            <BackControl back={{ ...back, label: back.deskLabel ?? back.label }} className="b-btn b-btn--ghost v-deskback">
              <ArrowLeft className="b-icon b-icon--dir" aria-hidden />
              {back.deskLabel ?? back.label}
            </BackControl>
          </div>
        ) : null}
        {heading && title ? <h1 className="b-h1 v-desk-heading">{title}</h1> : null}
        {children}
      </main>

      {(nav ?? !back) ? (
        <nav className="b-vnav v-nav v-phone-only" aria-label={t("nav.label")}>
          {NAV.map(({ key, href, icon: Icon }) => (
            <Link
              key={key}
              className={cx("b-vnav__item", key === active && "is-active")}
              href={href}
              aria-current={key === active ? "page" : undefined}
            >
              <Icon className="b-icon" aria-hidden />
              {t(`nav.${key}`)}
            </Link>
          ))}
        </nav>
      ) : null}
    </>
  );
}

export function PrivacyLine({ className }: { className?: string }) {
  const t = useTranslations("verify");
  return (
    <p className={cx("b-small v-privacy", className)}>
      <Lock className="b-icon" aria-hidden />
      {t("privacyLine")}
    </p>
  );
}
