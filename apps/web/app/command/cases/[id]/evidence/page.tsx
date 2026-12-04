import { guard } from "@/components/command/server";
import { EvidenceTab } from "@/components/command/case/evidence";

export default async function Page() {
  await guard("/command/cases");
  return <EvidenceTab />;
}
