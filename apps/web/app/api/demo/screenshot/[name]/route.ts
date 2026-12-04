import { fail } from "@/lib/api";
import { FEE_REFUND_SCREENSHOT_SVG } from "@/lib/demo/screenshot";

// GET /api/demo/screenshot/fee-refund-portal: the evidence image of the hero scenario.
// A static, generic drawing with a SIMULATED SCAM EXAMPLE watermark (rule 3.5.1).
// This is the one route that answers with an image instead of the JSON envelope.
export async function GET(
  _request: Request,
  context: { params: Promise<{ name: string }> },
) {
  const { name } = await context.params;
  if (name !== "fee-refund-portal") {
    return fail("NOT_FOUND", "This image was not found.");
  }
  return new Response(FEE_REFUND_SCREENSHOT_SVG, {
    headers: {
      "content-type": "image/svg+xml; charset=utf-8",
      "cache-control": "public, max-age=3600",
      "content-security-policy":
        "default-src 'none'; style-src 'unsafe-inline'",
      "x-content-type-options": "nosniff",
    },
  });
}
