import { ok } from "@/lib/api";
import { casesResponseSchema } from "@/lib/contracts";
import { CASE_READERS, requireRole } from "@/lib/demo/access";
import { handle } from "@/lib/demo/http";
import { getStore } from "@/lib/demo/store";
import { toCaseSummary } from "@/lib/demo/views";

// GET /api/command/cases?status=: cases, newest reference first.
// status can be "open", "closed", or one workflow status.
export const GET = handle("command/cases", (request: Request) => {
  requireRole(request, CASE_READERS);
  const status = new URL(request.url).searchParams.get("status");
  const rows = getStore()
    .cases.filter((row) => {
      if (!status) return true;
      if (status === "open") return row.status !== "closed";
      return row.status === status;
    })
    .sort((a, b) => b.ref.localeCompare(a.ref));
  return ok(casesResponseSchema.parse({ cases: rows.map(toCaseSummary) }));
});
