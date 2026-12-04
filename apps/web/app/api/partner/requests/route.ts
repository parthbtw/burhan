import { ok } from "@/lib/api";
import { takedownsResponseSchema } from "@/lib/contracts";
import { requirePartner } from "@/lib/demo/access";
import { handle } from "@/lib/demo/http";
import { listPartnerRequests } from "@/lib/demo/takedowns";

// GET /api/partner/requests?status=: requests addressed to the partner behind the current
// persona, and to no one else. status can be "open" or one request status.
export const GET = handle("partner/requests", (request: Request) => {
  const viewer = requirePartner(request);
  const status = new URL(request.url).searchParams.get("status") ?? undefined;
  return ok(
    takedownsResponseSchema.parse({
      requests: listPartnerRequests(viewer.partner_id, status),
    }),
  );
});
