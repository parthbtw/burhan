import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { CheckScreen } from "@/components/verify/check-screen";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("verify.titles");
  return { title: t("check") };
}

export default function CheckPage() {
  return (
    <Suspense fallback={null}>
      <CheckScreen />
    </Suspense>
  );
}
