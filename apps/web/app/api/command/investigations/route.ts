import { startInvestigationRequestSchema } from "@/lib/contracts";
import { ANALYST_ONLY, requireRole } from "@/lib/demo/access";
import { handle, readJson } from "@/lib/demo/http";
import { startInvestigation } from "@/lib/demo/investigation";

// POST /api/command/investigations: start an investigation and stream its events
// (Server-Sent Events). In this build every run is a replay of a
// recorded investigation: nothing is looked up on the internet. The run keeps going on the
// server if the browser disconnects, and the result is stored either way.
export const POST = handle(
  "command/investigations",
  async (request: Request) => {
    const viewer = requireRole(request, ANALYST_ONLY);
    const input = await readJson(
      request,
      startInvestigationRequestSchema,
      "Enter the link or address to investigate.",
    );
    const run = startInvestigation(input, viewer);
    return new Response(run.stream, {
      headers: {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-store, no-transform",
        connection: "keep-alive",
        "x-accel-buffering": "no",
        "x-investigation-id": run.id,
      },
    });
  },
);
