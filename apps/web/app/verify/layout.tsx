import type { Metadata, Viewport } from "next";
import { IBM_Plex_Mono } from "next/font/google";
import { getTranslations } from "next-intl/server";
import { RegisterServiceWorker } from "@/components/verify/service-worker";
import { VerifyShell } from "@/components/verify/shell";
import "@/components/verify/verify.css";
import "@/components/verify/motion.css";

// Evidence (addresses, codes, references) is always set in IBM Plex Mono (docs/design/DESIGN.md).
const plexMono = IBM_Plex_Mono({
  variable: "--font-plex-mono",
  subsets: ["latin"],
  weight: ["400", "500"],
});

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("verify.meta");
  return {
    title: { default: t("title"), template: `%s | ${t("title")}` },
    description: t("description"),
    appleWebApp: { capable: true, title: t("shortTitle"), statusBarStyle: "default" },
    icons: { icon: "/icons/icon.svg", apple: "/icons/apple-touch-icon.png" },
  };
}

export const viewport: Viewport = {
  themeColor: "#f2e6df",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

// Burhan Verify: the phone layout under 1024px, the laptop layout from 1024px.
export default function VerifyLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <VerifyShell fontClassName={plexMono.variable}>{children}</VerifyShell>
      <RegisterServiceWorker />
    </>
  );
}
