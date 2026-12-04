import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { DirectoryScreen } from "@/components/verify/directory-screen";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("verify.titles");
  return { title: t("directory") };
}

export default function DirectoryPage() {
  return (
    <Suspense fallback={null}>
      <DirectoryScreen />
    </Suspense>
  );
}
