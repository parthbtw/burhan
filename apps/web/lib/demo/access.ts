import "server-only";
// "View as" personas. This is a demo mechanism, not authentication:
// the cookie only says which seeded persona the presenter is looking through.
// Supabase Auth replaces it in P1 (decision D-20).
import type { DemoUser } from "@/lib/contracts";
import { demoConfig } from "./config";
import { DemoError } from "./errors";
import { DEFAULT_PERSONA_ID } from "./fixtures/people";
import { getStore } from "./store";
import type { DemoRole, DemoUserRow } from "./types";

export const VIEW_AS_COOKIE = "burhan_view_as";

export type Viewer = DemoUser;

export function toDemoUser(row: DemoUserRow): DemoUser {
  const partner = row.partner_id
    ? getStore().partners.find((item) => item.id === row.partner_id)
    : undefined;
  return {
    id: row.id,
    display_name: row.display_name,
    role: row.role,
    partner_id: row.partner_id,
    partner_name: partner?.name ?? null,
    title: row.title,
    initials: row.initials,
  };
}

export function listPersonas(): DemoUser[] {
  return getStore().demoUsers.map(toDemoUser);
}

export function findPersona(id: string): DemoUser | null {
  const row = getStore().demoUsers.find((item) => item.id === id);
  return row ? toDemoUser(row) : null;
}

// Unknown or missing values fall back to the analyst, the default demo persona.
// Server components can pass (await cookies()).get(VIEW_AS_COOKIE)?.value.
export function viewerFromCookieValue(
  value: string | null | undefined,
): Viewer {
  const persona = value ? findPersona(value) : null;
  return persona ?? (findPersona(DEFAULT_PERSONA_ID) as Viewer);
}

function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) {
      try {
        return decodeURIComponent(rest.join("="));
      } catch {
        return null;
      }
    }
  }
  return null;
}

export function viewerFromRequest(request: Request): Viewer {
  return viewerFromCookieValue(readCookie(request, VIEW_AS_COOKIE));
}

// Without real sign-in, the console must not answer at all outside demo mode.
export function requireDemoMode(): void {
  if (!demoConfig.demoMode) {
    throw new DemoError(
      "DEMO_ONLY",
      "This is available only when DEMO_MODE is on.",
    );
  }
}

// Scopes a Command route. Partners are never in the allowed list, so every /api/command
// route answers them with FORBIDDEN_ROLE.
export function requireRole(request: Request, allowed: DemoRole[]): Viewer {
  requireDemoMode();
  const viewer = viewerFromRequest(request);
  if (!allowed.includes(viewer.role)) {
    throw new DemoError(
      "FORBIDDEN_ROLE",
      `The ${viewer.role} view cannot do this.`,
    );
  }
  return viewer;
}

// Scopes a partner route to the partner behind the current persona.
export function requirePartner(
  request: Request,
): Viewer & { partner_id: string } {
  requireDemoMode();
  const viewer = viewerFromRequest(request);
  if (viewer.role !== "partner" || !viewer.partner_id) {
    throw new DemoError(
      "FORBIDDEN_ROLE",
      "Only a partner view can open partner requests.",
    );
  }
  return viewer as Viewer & { partner_id: string };
}

export const ANALYST_ONLY: DemoRole[] = ["analyst", "admin"];
export const CASE_READERS: DemoRole[] = ["analyst", "admin", "legal", "comms"];
export const ALERT_MANAGERS: DemoRole[] = ["analyst", "admin", "comms"];
export const ALERT_APPROVERS: DemoRole[] = [
  "analyst",
  "admin",
  "comms",
  "legal",
];

export function actorOf(viewer: Viewer): { role: string; name: string } {
  return { role: viewer.role, name: viewer.display_name };
}
