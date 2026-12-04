import { ok } from "@/lib/api";
import { viewAsRequestSchema, viewAsResponseSchema } from "@/lib/contracts";
import {
  findPersona,
  listPersonas,
  requireDemoMode,
  VIEW_AS_COOKIE,
  viewerFromRequest,
} from "@/lib/demo/access";
import { invalid } from "@/lib/demo/errors";
import { handle, readJson } from "@/lib/demo/http";

// GET /api/demo/view-as: the current demo persona and the list to choose from.
// This is a demo mechanism, not sign-in.
export const GET = handle("demo/view-as", (request: Request) => {
  requireDemoMode();
  return ok(
    viewAsResponseSchema.parse({
      current: viewerFromRequest(request),
      personas: listPersonas(),
    }),
  );
});

// POST /api/demo/view-as: switch persona. Sets the burhan_view_as cookie.
export const POST = handle("demo/view-as", async (request: Request) => {
  requireDemoMode();
  const input = await readJson(
    request,
    viewAsRequestSchema,
    "Choose a persona.",
  );
  const persona = findPersona(input.demo_user_id);
  if (!persona) throw invalid("This persona does not exist.");
  const response = ok(
    viewAsResponseSchema.parse({ current: persona, personas: listPersonas() }),
  );
  response.cookies.set(VIEW_AS_COOKIE, persona.id, {
    path: "/",
    sameSite: "lax",
    httpOnly: true,
    maxAge: 60 * 60 * 12,
  });
  return response;
});
