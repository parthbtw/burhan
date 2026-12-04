import { guard } from "@/components/command/server";
import { AlertsScreen } from "@/components/command/screens/alerts";

export default async function Page() {
  await guard("/command/alerts");
  return <AlertsScreen />;
}
