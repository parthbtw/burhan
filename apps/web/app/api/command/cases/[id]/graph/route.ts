import { ok } from "@/lib/api";
import { graphResponseSchema } from "@/lib/contracts";
import { CASE_READERS, requireRole } from "@/lib/demo/access";
import { handle } from "@/lib/demo/http";
import { caseGraph, findCase } from "@/lib/demo/views";

// GET /api/command/cases/[id]/graph: nodes and edges of the Scam Network Map.
// Node ids are "type:value", the same ids the investigation stream uses.
export const GET = handle(
  "command/cases/[id]/graph",
  async (request: Request, context: { params: Promise<{ id: string }> }) => {
    requireRole(request, CASE_READERS);
    const { id } = await context.params;
    return ok(graphResponseSchema.parse(caseGraph(findCase(id))));
  },
);
