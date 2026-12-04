import { ok } from "@/lib/api";
import { takedownsResponseSchema } from "@/lib/contracts";
import { ANALYST_ONLY, CASE_READERS, requireRole } from "@/lib/demo/access";
import { handle } from "@/lib/demo/http";
import { draftTakedowns, listTakedowns } from "@/lib/demo/takedowns";
import { findCase } from "@/lib/demo/views";

// POST /api/command/cases/[id]/takedowns: draft one request per partner from the case's
// indicators, with the latest Evidence Pack attached (one is created if there is none).
// Safe to call again: drafts are refreshed, sent requests are not touched.
export const POST = handle(
  "command/cases/[id]/takedowns",
  async (request: Request, context: { params: Promise<{ id: string }> }) => {
    const viewer = requireRole(request, ANALYST_ONLY);
    const { id } = await context.params;
    return ok(
      takedownsResponseSchema.parse({ requests: draftTakedowns(id, viewer) }),
    );
  },
);

// GET /api/command/cases/[id]/takedowns: the requests of this case.
export const GET = handle(
  "command/cases/[id]/takedowns",
  async (request: Request, context: { params: Promise<{ id: string }> }) => {
    requireRole(request, CASE_READERS);
    const { id } = await context.params;
    return ok(
      takedownsResponseSchema.parse({
        requests: listTakedowns({ caseId: findCase(id).id }),
      }),
    );
  },
);
