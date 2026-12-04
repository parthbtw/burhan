import { CasesScreen } from "@/components/command/screens/cases";
import { guard } from "@/components/command/server";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[] }>;
}) {
  await guard("/command/cases");
  const { q } = await searchParams;
  const query = typeof q === "string" ? q : "";
  // The key resets the screen's own search field when a new search arrives from the top bar.
  return <CasesScreen key={query} initialQuery={query} />;
}
