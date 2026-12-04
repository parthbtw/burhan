import { ok } from "@/lib/api";
import { changesResponseSchema } from "@/lib/contracts";
import { readChanges } from "@/lib/demo/data";
import { errorResponse } from "@/lib/demo/http";

export const dynamic = "force-dynamic";

// GET /api/changes: the data version of whichever backend is active. Screens watch it
// (realtime ping or 2-second poll) and refetch when it changes. It carries no data, so it
// needs no role.
export async function GET() {
  try {
    const state = await readChanges();
    return ok(
      changesResponseSchema.parse({
        version: state.version,
        seeded_at: state.seeded_at,
      }),
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    return errorResponse(error, "changes");
  }
}
