import { ok } from "@/lib/api";
import { caseCommentRequestSchema, caseDetailSchema } from "@/lib/contracts";
import { ANALYST_ONLY, requireRole } from "@/lib/demo/access";
import { addCaseComment } from "@/lib/demo/cases";
import { handle, readJson } from "@/lib/demo/http";

// POST /api/command/cases/[id]/comments: add a comment to the case timeline.
export const POST = handle(
  "command/cases/[id]/comments",
  async (request: Request, context: { params: Promise<{ id: string }> }) => {
    const viewer = requireRole(request, ANALYST_ONLY);
    const { id } = await context.params;
    const input = await readJson(
      request,
      caseCommentRequestSchema,
      "Write a comment first.",
    );
    return ok(caseDetailSchema.parse(addCaseComment(id, input.note, viewer)), {
      status: 201,
    });
  },
);
