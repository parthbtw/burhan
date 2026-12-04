import { NotPartner } from "@/components/command/screens/partner-gate";
import { PartnerRequestScreen } from "@/components/command/screens/partner-request";
import { getViewer } from "@/components/command/server";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await getViewer();
  if (viewer.role !== "partner") return <NotPartner />;
  const { id } = await params;
  return <PartnerRequestScreen requestId={decodeURIComponent(id)} />;
}
