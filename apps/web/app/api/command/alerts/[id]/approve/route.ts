import { ok } from "@/lib/api";
import { alertRecordSchema } from "@/lib/contracts";
import { ALERT_APPROVERS, requireRole } from "@/lib/demo/access";
import { approveAlert } from "@/lib/demo/alerts";
import { handle } from "@/lib/demo/http";

// POST /api/command/alerts/[id]/approve: a person approves the draft warning.
export const POST = handle(
  "command/alerts/[id]/approve",
  async (request: Request, context: { params: Promise<{ id: string }> }) => {
    const viewer = requireRole(request, ALERT_APPROVERS);
    const { id } = await context.params;
    return ok(alertRecordSchema.parse(approveAlert(id, viewer)));
  },
);
