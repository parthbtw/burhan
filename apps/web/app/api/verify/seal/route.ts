import { ok } from "@/lib/api";
import {
  sealVerifyRequestSchema,
  sealVerifyResponseSchema,
} from "@/lib/contracts";
import { handle, readJson } from "@/lib/demo/http";
import { clientKey } from "@/lib/demo/rate-limit";
import { enforceSealRateLimit, verifySealCode } from "@/lib/seal/service";

// POST /api/verify/seal: verify a Burhan code, with the message text when the user has it.
// At most 10 checks per minute per IP address.
export const POST = handle("verify/seal", async (request: Request) => {
  enforceSealRateLimit(clientKey(request));
  const input = await readJson(
    request,
    sealVerifyRequestSchema,
    "Enter the 8-character Burhan code, for example 7K4Q-2M9X.",
  );
  return ok(sealVerifyResponseSchema.parse(verifySealCode(input)));
});
