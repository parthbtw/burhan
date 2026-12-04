import type { Metadata } from "next";
import { IBM_Plex_Mono } from "next/font/google";
import { getTranslations } from "next-intl/server";
import { CommandShell } from "@/components/command/shell";
import { getViewer, personas } from "@/components/command/server";
import { env } from "@/lib/env";
import "@/components/command/command.css";
import "@/components/command/motion.css";

// Evidence (domains, codes, references, hashes) is always set in IBM Plex Mono.
const plexMono = IBM_Plex_Mono({
  variable: "--font-plex-mono",
  subsets: ["latin"],
  weight: ["400", "500"],
});

export const metadata: Metadata = {
  title: "Burhan Command",
};

export default async function CommandLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // "View as" is a demo switch, not a login. Without real sign-in the console stays closed
  // outside demo mode, the same way the API answers DEMO_ONLY.
  if (!env.demoMode) {
    const t = await getTranslations("command.shell");
    return (
      <div className="b-root" style={{ padding: 24 }}>
        <div className="b-empty">
          <p className="b-empty__title">{t("closedTitle")}</p>
          <p>{t("closedBody")}</p>
        </div>
      </div>
    );
  }
  const viewer = await getViewer();
  return (
    <CommandShell viewer={viewer} personas={personas()} fontClass={plexMono.variable}>
      {children}
    </CommandShell>
  );
}
