import { DemoScreen } from "@/components/command/screens/demo";
import { guard } from "@/components/command/server";
import { resetDemoAction } from "../actions";

export default async function Page() {
  await guard("/command/demo");
  return <DemoScreen resetAction={resetDemoAction} />;
}
