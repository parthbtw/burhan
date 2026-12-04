import { ok } from "@/lib/api";
import { investigationDetailSchema } from "@/lib/contracts";
import { CASE_READERS, requireRole } from "@/lib/demo/access";
import { notFound } from "@/lib/demo/errors";
import { handle } from "@/lib/demo/http";
import { getStore } from "@/lib/demo/store";
import { toInvestigation } from "@/lib/demo/views";

// GET /api/command/investigations/[id]: a stored run with every event sent so far,
// so a reloaded page can redraw the timeline and the graph.
export const GET = handle(
  "command/investigations/[id]",
  async (request: Request, context: { params: Promise<{ id: string }> }) => {
    requireRole(request, CASE_READERS);
    const { id } = await context.params;
    const row = getStore().investigations.find((item) => item.id === id);
    if (!row) throw notFound("The investigation");
    return ok(investigationDetailSchema.parse(toInvestigation(row)));
  },
);
