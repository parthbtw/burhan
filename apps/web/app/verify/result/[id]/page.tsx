import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ResultScreen } from "@/components/verify/result-screen";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("verify.titles");
  return { title: t("result") };
}

// The result itself is read from this browser tab: the server never stores what a person checks.
export default async function ResultPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ResultScreen id={id} />;
}
