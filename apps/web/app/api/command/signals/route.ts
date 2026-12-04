import { ok } from "@/lib/api";
import { signalSourceSchema, signalsResponseSchema } from "@/lib/contracts";
import { ANALYST_ONLY, requireRole } from "@/lib/demo/access";
import { handle } from "@/lib/demo/http";
import { getStore } from "@/lib/demo/store";
import { toSignal } from "@/lib/demo/views";

// GET /api/command/signals?source=&case_id=&limit=&offset=: the Signal Inbox, newest first.
export const GET = handle("command/signals", (request: Request) => {
  requireRole(request, ANALYST_ONLY);
  const params = new URL(request.url).searchParams;
  const source = signalSourceSchema.safeParse(params.get("source"));
  const caseId = params.get("case_id");
  const limit = Math.min(500, Math.max(1, Number(params.get("limit")) || 100));
  const offset = Math.max(0, Number(params.get("offset")) || 0);
  const store = getStore();
  const caseRow = caseId
    ? store.cases.find((row) => row.id === caseId || row.ref === caseId)
    : undefined;
  const rows = store.signals
    .filter(
      (row) =>
        (!source.success || row.source === source.data) &&
        (!caseId || (caseRow !== undefined && row.case_id === caseRow.id)),
    )
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  return ok(
    signalsResponseSchema.parse({
      signals: rows.slice(offset, offset + limit).map(toSignal),
      total: rows.length,
    }),
  );
});
