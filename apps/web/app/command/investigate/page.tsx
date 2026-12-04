import { InvestigateScreen } from "@/components/command/screens/investigate";
import { guard } from "@/components/command/server";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ target?: string | string[] }>;
}) {
  await guard("/command/investigate");
  const { target } = await searchParams;
  const initial = typeof target === "string" ? target : "";
  return <InvestigateScreen key={initial} initialTarget={initial} />;
}
