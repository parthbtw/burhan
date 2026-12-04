// Which Command routes each demo role may open.
// Shared by the server guard and the client shell. The API enforces the same scoping again:
// hiding a link here is never the security boundary.
export type Role = "analyst" | "legal" | "comms" | "partner" | "admin";

export function homeFor(role: Role): string {
  if (role === "partner") return "/command/partner";
  if (role === "legal") return "/command/cases";
  if (role === "comms") return "/command/alerts";
  return "/command";
}

const under = (path: string, base: string) => path === base || path.startsWith(`${base}/`);

export function canOpen(role: Role, path: string): boolean {
  // The partner area answers every role: non-partners get an explanation there.
  if (under(path, "/command/partner")) return true;
  if (role === "partner") return false;
  if (role === "analyst" || role === "admin") return true;
  if (under(path, "/command/cases")) return true;
  if (role === "comms") return under(path, "/command/alerts");
  return false;
}

export const isReadOnly = (role: Role) => role === "legal" || role === "comms";

// "Aisha, Analyst" for staff with a job title, the plain name for everyone else.
export function personaLabel(persona: {
  display_name: string;
  role: Role;
  title: string | null;
}): string {
  if (persona.role === "analyst" && persona.title) {
    return `${persona.display_name}, ${persona.title.split(",")[0]}`;
  }
  return persona.display_name;
}
