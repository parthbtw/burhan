import { guard } from "@/components/command/server";
import { RegistryScreen } from "@/components/command/screens/registry";

export default async function Page() {
  await guard("/command/registry");
  return <RegistryScreen />;
}
