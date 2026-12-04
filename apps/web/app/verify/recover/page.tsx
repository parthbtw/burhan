import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { RecoverScreen } from "@/components/verify/recover-screen";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("verify.titles");
  return { title: t("recover") };
}

export default function RecoverPage() {
  return (
    <Suspense fallback={null}>
      <RecoverScreen />
    </Suspense>
  );
}
