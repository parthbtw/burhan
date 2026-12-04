import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { SealScreen } from "@/components/verify/seal-screen";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("verify.titles");
  return { title: t("seal") };
}

export default function SealPage() {
  return <SealScreen />;
}
