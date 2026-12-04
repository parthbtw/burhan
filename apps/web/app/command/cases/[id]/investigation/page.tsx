import { guard } from "@/components/command/server";
import { InvestigationTab } from "@/components/command/case/investigation";

export default async function Page() {
  await guard("/command/cases");
  return <InvestigationTab />;
}
