import { guard } from "@/components/command/server";
import { SignalsTimelineTab } from "@/components/command/case/signals";

export default async function Page() {
  await guard("/command/cases");
  return <SignalsTimelineTab focus="timeline" />;
}
