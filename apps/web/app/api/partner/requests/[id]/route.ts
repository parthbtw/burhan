import { ok } from "@/lib/api";
import { partnerRequestDetailSchema } from "@/lib/contracts";
import { requirePartner } from "@/lib/demo/access";
import { handle } from "@/lib/demo/http";
import { getPartnerRequest } from "@/lib/demo/takedowns";

// GET /api/partner/requests/[id]: one request with its Evidence Pack and its history.
// A request that belongs to another partner answers NOT_FOUND, as if it did not exist.
export const GET = handle(
  "partner/requests/[id]",
  async (request: Request, context: { params: Promise<{ id: string }> }) => {
    const viewer = requirePartner(request);
    const { id } = await context.params;
    return ok(
      partnerRequestDetailSchema.parse(
        getPartnerRequest(id, {
          partner_id: viewer.partner_id,
          name: viewer.partner_name ?? viewer.display_name,
        }),
      ),
    );
  },
);
