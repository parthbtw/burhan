import { ok } from "@/lib/api";
import { lookalikesResponseSchema } from "@/lib/contracts";
import { ANALYST_ONLY, requireRole } from "@/lib/demo/access";
import { handle } from "@/lib/demo/http";
import { listLookalikes } from "@/lib/demo/lookalikes";

// GET /api/command/lookalikes: Look-alike Watch candidates, highest risk first.
export const GET = handle("command/lookalikes", (request: Request) => {
  requireRole(request, ANALYST_ONLY);
  return ok(lookalikesResponseSchema.parse({ lookalikes: listLookalikes() }));
});
