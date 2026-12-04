import { ok } from "@/lib/api";
import { takedownSendResponseSchema } from "@/lib/contracts";
import { ANALYST_ONLY, requireRole } from "@/lib/demo/access";
import { handle } from "@/lib/demo/http";
import { sendAllTakedowns } from "@/lib/demo/takedowns";

// POST /api/command/cases/[id]/takedowns/send-all: approve and send every draft of the case.
// Sending is simulated: the requests become visible in the partner views, and the case
// moves to "action". No real message leaves Burhan.
export const POST = handle(
  "command/cases/[id]/takedowns/send-all",
  async (request: Request, context: { params: Promise<{ id: string }> }) => {
    const viewer = requireRole(request, ANALYST_ONLY);
    const { id } = await context.params;
    return ok(takedownSendResponseSchema.parse(sendAllTakedowns(id, viewer)));
  },
);
