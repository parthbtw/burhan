import { guard } from "@/components/command/server";
import { LookalikesScreen } from "@/components/command/screens/lookalikes";

export default async function Page() {
  await guard("/command/lookalikes");
  return <LookalikesScreen />;
}
