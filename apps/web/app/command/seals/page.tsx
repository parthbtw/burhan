import { guard } from "@/components/command/server";
import { SealsScreen } from "@/components/command/screens/seals";

export default async function Page() {
  await guard("/command/seals");
  return <SealsScreen />;
}
