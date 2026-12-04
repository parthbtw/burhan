import { guard } from "@/components/command/server";
import { TakedownsTab } from "@/components/command/case/takedowns";

export default async function Page() {
  await guard("/command/cases");
  return <TakedownsTab />;
}
