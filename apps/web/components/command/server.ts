import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { DemoUser } from "@/lib/contracts";
import { listPersonas, VIEW_AS_COOKIE, viewerFromCookieValue } from "@/lib/demo/access";
import { canOpen, homeFor, type Role } from "./roles";

// The demo persona behind this request. This is the "View as" cookie, not authentication.
export async function getViewer(): Promise<DemoUser> {
  return viewerFromCookieValue((await cookies()).get(VIEW_AS_COOKIE)?.value);
}

// Server-side route guard: a persona that may not open this route is sent to its own home.
// A partner never reaches an analyst screen; the API scopes the data a second time.
export async function guard(path: string): Promise<DemoUser> {
  const viewer = await getViewer();
  const role = viewer.role as Role;
  if (!canOpen(role, path)) redirect(homeFor(role));
  return viewer;
}

export function personas(): DemoUser[] {
  return listPersonas();
}
