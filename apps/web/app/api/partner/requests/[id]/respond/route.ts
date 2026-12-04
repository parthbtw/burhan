import { ok } from "@/lib/api";
import {
  partnerRequestDetailSchema,
  partnerRespondRequestSchema,
} from "@/lib/contracts";
import { requirePartner } from "@/lib/demo/access";
import { handle, readJson } from "@/lib/demo/http";
import { respondToRequest } from "@/lib/demo/takedowns";

// POST /api/partner/requests/[id]/respond: received, action_taken, cant_act (needs a note),
// or need_info. On action_taken Burhan re-checks the target (simulated), marks it
// neutralized, and stops the exposure timer of the case when its main channel is down.
export const POST = handle(
  "partner/requests/[id]/respond",
  async (request: Request, context: { params: Promise<{ id: string }> }) => {
    const viewer = requirePartner(request);
    const { id } = await context.params;
    const input = await readJson(
      request,
      partnerRespondRequestSchema,
      "Choose an action. A reason is required when you cannot act.",
    );
    return ok(
      partnerRequestDetailSchema.parse(
        respondToRequest(
          id,
          {
            partner_id: viewer.partner_id,
            name: viewer.partner_name ?? viewer.display_name,
          },
          input,
        ),
      ),
    );
  },
);
