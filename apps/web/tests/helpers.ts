// Helpers shared by the backend tests. Not a test file.
// Every test file that imports server modules must start with:
//   vi.mock("server-only", () => ({}));
import type { DemoUser } from "@/lib/contracts";

// Demo "now": Tue 10 Nov 2026, 14:30 Dubai time (docs/design/DEMO_FACTS.md).
export const DEMO_NOW = new Date("2026-11-10T10:30:00.000Z");

export const analyst: DemoUser = {
  id: "analyst-aisha",
  display_name: "Aisha",
  role: "analyst",
  partner_id: null,
  partner_name: null,
  title: "Analyst, Fujairah Finance Department",
  initials: "AH",
};

export function apiRequest(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    persona?: string;
    ip?: string;
  } = {},
): Request {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) headers["content-type"] = "application/json";
  if (options.persona) headers.cookie = `burhan_view_as=${options.persona}`;
  if (options.ip) headers["x-forwarded-for"] = options.ip;
  return new Request(`http://localhost${path}`, {
    method: options.method ?? (options.body !== undefined ? "POST" : "GET"),
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
}

export function params<T extends Record<string, string>>(value: T) {
  return { params: Promise.resolve(value) };
}

export async function readEnvelope<T = unknown>(
  response: Response,
): Promise<{
  status: number;
  data?: T;
  error?: { code: string; message: string };
}> {
  const body = (await response.json()) as {
    data?: T;
    error?: { code: string; message: string };
  };
  return { status: response.status, ...body };
}
