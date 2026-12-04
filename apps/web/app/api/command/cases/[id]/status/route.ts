import { ok } from "@/lib/api";
import { caseDetailSchema, caseStatusRequestSchema } from "@/lib/contracts";
import { ANALYST_ONLY, requireRole } from "@/lib/demo/access";
import { changeCaseStatus } from "@/lib/demo/cases";
import { handle, readJson } from "@/lib/demo/http";

// POST /api/command/cases/[id]/status: move a case along the workflow, with a note.
// Moving to "verified" is the human confirmation that marks the primary indicators as fake.
export const POST = handle(
  "command/cases/[id]/status",
  async (request: Request, context: { params: Promise<{ id: string }> }) => {
    const viewer = requireRole(request, ANALYST_ONLY);
    const { id } = await context.params;
    const input = await readJson(request, caseStatusRequestSchema);
    return ok(
      caseDetailSchema.parse(
        changeCaseStatus(id, input.to_status, input.note, viewer),
      ),
    );
  },
);
