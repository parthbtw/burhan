import Link from "next/link";
import { ChevronRight, MonitorCog, ShieldCheck } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { LanguageToggle } from "@/components/shared/language-toggle";
import { BurhanLogo } from "@/components/shared/logo";

// Entry page: one door for citizens (Verify) and one for government teams and partners (Command).
export default async function LandingPage() {
  const t = await getTranslations();
  const doors = [
    { href: "/verify", icon: ShieldCheck, title: t("landing.verifyTitle"), body: t("landing.verifyBody") },
    { href: "/command", icon: MonitorCog, title: t("landing.commandTitle"), body: t("landing.commandBody") },
  ];
  return (
    <div className="b-root b-root--verify" style={{ minHeight: "100dvh", background: "var(--b-frame)" }}>
      <main style={{ maxWidth: 720, margin: "0 auto", padding: "48px 16px", display: "flex", flexDirection: "column", gap: 28 }}>
        <header className="b-spread">
          <div className="b-vtop__title">
            <BurhanLogo />
            {t("common.appName")}
          </div>
          <LanguageToggle className="b-btn b-btn--ghost" />
        </header>
        <div>
          <h1 className="b-h1">{t("common.tagline")}</h1>
        </div>
        <nav className="b-stack" aria-label={t("common.appName")}>
          {doors.map(({ href, icon: Icon, title, body }) => (
            <Link key={href} href={href} className="b-action">
              <Icon className="b-icon b-icon--lg" aria-hidden />
              <span>
                <span className="b-row__title" style={{ display: "block" }}>
                  {title}
                </span>
                <span className="b-row__sub">{body}</span>
              </span>
              <ChevronRight className="b-icon b-icon--dir b-action__chev" aria-hidden />
            </Link>
          ))}
        </nav>
      </main>
    </div>
  );
}
