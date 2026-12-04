import { PartnerInboxScreen } from "@/components/command/screens/partner-inbox";
import { NotPartner } from "@/components/command/screens/partner-gate";
import { getViewer } from "@/components/command/server";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[] }>;
}) {
  const viewer = await getViewer();
  // The partner area is for partner personas. Everyone else gets an explanation, not data.
  if (viewer.role !== "partner") return <NotPartner />;
  const { q } = await searchParams;
  const query = typeof q === "string" ? q : "";
  return <PartnerInboxScreen key={query} initialQuery={query} />;
}
