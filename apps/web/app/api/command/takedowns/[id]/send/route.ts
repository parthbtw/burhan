import { ok } from "@/lib/api";
import { takedownSendResponseSchema } from "@/lib/contracts";
import { ANALYST_ONLY, requireRole } from "@/lib/demo/access";
import { handle } from "@/lib/demo/http";
import { sendTakedown } from "@/lib/demo/takedowns";

// POST /api/command/takedowns/[id]/send: approve and send one draft request (simulated).
export const POST = handle(
  "command/takedowns/[id]/send",
  async (request: Request, context: { params: Promise<{ id: string }> }) => {
    const viewer = requireRole(request, ANALYST_ONLY);
    const { id } = await context.params;
    return ok(takedownSendResponseSchema.parse(sendTakedown(id, viewer)));
  },
);
