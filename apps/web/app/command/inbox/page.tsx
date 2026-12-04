import { guard } from "@/components/command/server";
import { InboxScreen } from "@/components/command/screens/inbox";

export default async function Page() {
  await guard("/command/inbox");
  return <InboxScreen />;
}
