import { ok } from "@/lib/api";
import {
  caseFindingsRequestSchema,
  caseFindingsResponseSchema,
} from "@/lib/contracts";
import { ANALYST_ONLY, requireRole } from "@/lib/demo/access";
import { acceptFindings } from "@/lib/demo/cases";
import { handle, readOptionalJson } from "@/lib/demo/http";

// POST /api/command/cases/[id]/findings: the analyst accepts the investigation report.
// The indicators it found join the case and the graph, and the sister domains are marked
// as confirmed fake. Until this call the report is only a suggestion.
export const POST = handle(
  "command/cases/[id]/findings",
  async (request: Request, context: { params: Promise<{ id: string }> }) => {
    const viewer = requireRole(request, ANALYST_ONLY);
    const { id } = await context.params;
    const input = await readOptionalJson(request, caseFindingsRequestSchema);
    return ok(
      caseFindingsResponseSchema.parse(
        acceptFindings(id, input.investigation_id, viewer),
      ),
    );
  },
);
