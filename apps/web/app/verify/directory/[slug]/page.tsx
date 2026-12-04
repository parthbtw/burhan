import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { EntityScreen } from "@/components/verify/entity-screen";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("verify.titles");
  return { title: t("directory") };
}

export default async function EntityPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <EntityScreen slug={slug} />;
}
