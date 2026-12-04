import { ok } from "@/lib/api";
import { alertRecordSchema } from "@/lib/contracts";
import { ALERT_MANAGERS, requireRole } from "@/lib/demo/access";
import { publishAlert } from "@/lib/demo/alerts";
import { handle } from "@/lib/demo/http";

// POST /api/command/alerts/[id]/publish: publish an approved warning. It then shows in
// GET /api/alerts and on the Verify home screen.
export const POST = handle(
  "command/alerts/[id]/publish",
  async (request: Request, context: { params: Promise<{ id: string }> }) => {
    const viewer = requireRole(request, ALERT_MANAGERS);
    const { id } = await context.params;
    return ok(alertRecordSchema.parse(publishAlert(id, viewer)));
  },
);
