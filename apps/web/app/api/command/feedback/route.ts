import { ok } from "@/lib/api";
import { feedbackListResponseSchema } from "@/lib/contracts";
import { ANALYST_ONLY, requireRole } from "@/lib/demo/access";
import { handle } from "@/lib/demo/http";
import { getStore } from "@/lib/demo/store";
import { toFeedback } from "@/lib/demo/views";

// GET /api/command/feedback: what citizens answered to "Was this result right?", newest first.
export const GET = handle("command/feedback", (request: Request) => {
  requireRole(request, ANALYST_ONLY);
  const rows = [...getStore().feedback].sort((a, b) =>
    b.created_at.localeCompare(a.created_at),
  );
  return ok(
    feedbackListResponseSchema.parse({
      feedback: rows.map(toFeedback),
      total: rows.length,
    }),
  );
});
