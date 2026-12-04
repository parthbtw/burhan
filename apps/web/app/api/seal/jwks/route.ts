import { ok } from "@/lib/api";
import { jwksResponseSchema } from "@/lib/contracts";
import publicJwk from "../../../../../../data/demo/scenario/seal-public-jwk.json";

export const dynamic = "force-dynamic";

// GET /api/seal/jwks: the public keys for checking sealed documents offline.
// Only the public half is here. The private key never leaves the server environment.
export function GET() {
  return ok(jwksResponseSchema.parse({ keys: [publicJwk] }), {
    headers: { "cache-control": "public, max-age=300" },
  });
}
