import { ok } from "@/lib/api";
import { alertsResponseSchema } from "@/lib/contracts";
import { listPublicAlerts } from "@/lib/demo/alerts";
import { handle } from "@/lib/demo/http";

// GET /api/alerts?emirate=: published public warnings, newest first.
export const GET = handle("alerts", (request: Request) => {
  const emirate = new URL(request.url).searchParams.get("emirate");
  return ok(alertsResponseSchema.parse({ alerts: listPublicAlerts(emirate) }));
});
