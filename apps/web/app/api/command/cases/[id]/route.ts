import { ok } from "@/lib/api";
import { caseDetailSchema } from "@/lib/contracts";
import { CASE_READERS, requireRole } from "@/lib/demo/access";
import { handle } from "@/lib/demo/http";
import { findCase, toCaseDetail } from "@/lib/demo/views";

// GET /api/command/cases/[id]: one case by id (case-0107) or reference (BRH-2026-0107).
export const GET = handle(
  "command/cases/[id]",
  async (request: Request, context: { params: Promise<{ id: string }> }) => {
    requireRole(request, CASE_READERS);
    const { id } = await context.params;
    return ok(caseDetailSchema.parse(toCaseDetail(findCase(id))));
  },
);
