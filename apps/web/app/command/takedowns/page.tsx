import { guard } from "@/components/command/server";
import { TakedownCenterScreen } from "@/components/command/screens/takedown-center";

export default async function Page() {
  await guard("/command/takedowns");
  return <TakedownCenterScreen />;
}
