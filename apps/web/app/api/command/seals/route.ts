import { ok } from "@/lib/api";
import {
  sealIssueRequestSchema,
  sealRecordSchema,
  sealsResponseSchema,
} from "@/lib/contracts";
import { ANALYST_ONLY, requireRole } from "@/lib/demo/access";
import { handle, readJson } from "@/lib/demo/http";
import { issueSeal, listSeals } from "@/lib/seal/service";

// GET /api/command/seals: the seal log and the failed verification attempts.
export const GET = handle("command/seals", (request: Request) => {
  requireRole(request, ANALYST_ONLY);
  return ok(sealsResponseSchema.parse(listSeals()));
});

// POST /api/command/seals: issue a Burhan code for an official message.
// sealed_text in the answer is the message with the "Burhan code" line added.
export const POST = handle("command/seals", async (request: Request) => {
  const viewer = requireRole(request, ANALYST_ONLY);
  const input = await readJson(request, sealIssueRequestSchema);
  return ok(sealRecordSchema.parse(issueSeal(input, viewer.display_name)), {
    status: 201,
  });
});
