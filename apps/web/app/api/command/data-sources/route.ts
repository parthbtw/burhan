import { ok } from "@/lib/api";
import { dataSourcesResponseSchema } from "@/lib/contracts";
import { ANALYST_ONLY, requireRole } from "@/lib/demo/access";
import { handle } from "@/lib/demo/http";
import { getStore } from "@/lib/demo/store";
import { toDataSource } from "@/lib/demo/views";

// GET /api/command/data-sources: the open data sources and how each is used.
// Rows with status "planned" have not been retrieved yet and must be labelled "Planned".
export const GET = handle("command/data-sources", (request: Request) => {
  requireRole(request, ANALYST_ONLY);
  return ok(
    dataSourcesResponseSchema.parse({
      sources: getStore().dataSources.map(toDataSource),
    }),
  );
});
