import { ok } from "@/lib/api";
import { kpisResponseSchema } from "@/lib/contracts";
import { ANALYST_ONLY, requireRole } from "@/lib/demo/access";
import { handle } from "@/lib/demo/http";
import { getStore } from "@/lib/demo/store";
import { computeKpis } from "@/lib/kpi";

// GET /api/command/kpis: medians, reductions against the assumed baselines, and weekly trends.
export const GET = handle("command/kpis", (request: Request) => {
  requireRole(request, ANALYST_ONLY);
  const store = getStore();
  return ok(
    kpisResponseSchema.parse(
      computeKpis({
        cases: store.cases,
        takedowns: store.takedowns,
        baselines: store.kpiBaselines,
        now: new Date(),
      }),
    ),
  );
});
