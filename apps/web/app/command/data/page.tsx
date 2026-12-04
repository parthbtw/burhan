import { guard } from "@/components/command/server";
import { DataScreen } from "@/components/command/screens/data";

export default async function Page() {
  await guard("/command/data");
  return <DataScreen />;
}
