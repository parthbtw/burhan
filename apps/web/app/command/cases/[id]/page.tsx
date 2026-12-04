import { guard } from "@/components/command/server";
import { SummaryTab } from "@/components/command/case/summary";

export default async function Page() {
  await guard("/command/cases");
  return <SummaryTab />;
}
