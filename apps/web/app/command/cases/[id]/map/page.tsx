import { guard } from "@/components/command/server";
import { MapTab } from "@/components/command/case/map";

export default async function Page() {
  await guard("/command/cases");
  return <MapTab />;
}
