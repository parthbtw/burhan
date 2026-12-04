import { CaseFrame } from "@/components/command/case/frame";
import { guard } from "@/components/command/server";

// One frame for every tab of a case: breadcrumb, title, status, and the sliding tab line.
// The tabs are sub-routes, so each has its own address and the frame keeps its state between them.
export default async function CaseLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ id: string }>;
}) {
  await guard("/command/cases");
  const { id } = await params;
  return <CaseFrame caseKey={decodeURIComponent(id)}>{children}</CaseFrame>;
}
