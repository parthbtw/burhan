import { ok } from "@/lib/api";
import { feedbackRequestSchema, feedbackResponseSchema } from "@/lib/contracts";
import { enforceRateLimit, handle, readJson } from "@/lib/demo/http";
import { storeFeedback } from "@/lib/demo/reports";

// POST /api/verify/feedback: "Was this result right?" Stores the check id, the verdict shown,
// the choice, an optional note, and the text only when the user chose to send it.
export const POST = handle("verify/feedback", async (request: Request) => {
  enforceRateLimit(request, "verify-feedback", 30);
  const input = await readJson(request, feedbackRequestSchema);
  const row = storeFeedback(input);
  return ok(
    feedbackResponseSchema.parse({
      feedback_id: row.id,
      received_at: row.created_at,
    }),
  );
});
