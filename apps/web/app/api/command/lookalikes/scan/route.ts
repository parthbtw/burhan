import { ok } from "@/lib/api";
import {
  lookalikeScanRequestSchema,
  lookalikeScanResponseSchema,
} from "@/lib/contracts";
import { ANALYST_ONLY, requireRole } from "@/lib/demo/access";
import { handle, readOptionalJson } from "@/lib/demo/http";
import { scanLookalikes, scanLookalikesLive } from "@/lib/demo/lookalikes";

// POST /api/command/lookalikes/scan: run a scan. Body {"live": true} asks the engine for real
// DNS and RDAP checks of fresh candidates; otherwise (or when the engine is unavailable or its
// live lookups are off) the scan is simulated and the candidates are only marked as checked now.
export const POST = handle(
  "command/lookalikes/scan",
  async (request: Request) => {
    requireRole(request, ANALYST_ONLY);
    const body = await readOptionalJson(request, lookalikeScanRequestSchema);
    const result = body.live ? await scanLookalikesLive() : scanLookalikes();
    return ok(lookalikeScanResponseSchema.parse(result));
  },
);
