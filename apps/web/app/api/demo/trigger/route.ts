import { ok } from "@/lib/api";
import {
  demoTriggerRequestSchema,
  demoTriggerResponseSchema,
} from "@/lib/contracts";
import { ANALYST_ONLY, requireRole } from "@/lib/demo/access";
import { handle, readJson } from "@/lib/demo/http";
import { getStore } from "@/lib/demo/store";
import { runTrigger } from "@/lib/demo/triggers";
import { env } from "@/lib/env";

// POST /api/demo/trigger: make something happen on stage.
// new_lookalike adds a critical look-alike found today, report_burst adds 5 citizen reports
// to the hero case, partner_response makes the hosting provider acknowledge and act.
export const POST = handle("demo/trigger", async (request: Request) => {
  requireRole(request, ANALYST_ONLY);
  const input = await readJson(
    request,
    demoTriggerRequestSchema,
    "Choose a trigger.",
  );
  const message = await runTrigger(input.type, env.engineMock);
  return ok(
    demoTriggerResponseSchema.parse({
      type: input.type,
      message,
      version: getStore().version,
    }),
  );
});
