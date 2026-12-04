import { guard } from "@/components/command/server";
import { OverviewScreen } from "@/components/command/screens/overview";

export default async function Page() {
  await guard("/command");
  return <OverviewScreen />;
}
