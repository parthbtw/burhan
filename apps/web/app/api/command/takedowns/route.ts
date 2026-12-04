import { ok } from "@/lib/api";
import { takedownsResponseSchema } from "@/lib/contracts";
import { requireRole } from "@/lib/demo/access";
import { handle } from "@/lib/demo/http";
import { getStore } from "@/lib/demo/store";
import { listTakedowns } from "@/lib/demo/takedowns";

// GET /api/command/takedowns?case_id=&status=: the Takedown Center list, newest first.
export const GET = handle("command/takedowns", (request: Request) => {
  requireRole(request, ["analyst", "admin", "legal"]);
  const params = new URL(request.url).searchParams;
  const caseKey = params.get("case_id");
  const caseRow = caseKey
    ? getStore().cases.find((row) => row.id === caseKey || row.ref === caseKey)
    : undefined;
  return ok(
    takedownsResponseSchema.parse({
      requests:
        caseKey && !caseRow
          ? []
          : listTakedowns({
              caseId: caseRow?.id,
              status: params.get("status") ?? undefined,
            }),
    }),
  );
});
