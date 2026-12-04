import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { AskScreen } from "@/components/verify/ask-screen";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("verify.titles");
  return { title: t("ask") };
}

export default function AskPage() {
  return (
    <Suspense fallback={null}>
      <AskScreen />
    </Suspense>
  );
}
