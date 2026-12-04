import { ok } from "@/lib/api";
import { evidencePackSchema } from "@/lib/contracts";
import { ANALYST_ONLY, CASE_READERS, requireRole } from "@/lib/demo/access";
import { createEvidencePack, readEvidencePack } from "@/lib/demo/evidence";
import { handle } from "@/lib/demo/http";

// POST /api/command/cases/[id]/evidence-pack: build a new version of the Evidence Pack.
export const POST = handle(
  "command/cases/[id]/evidence-pack",
  async (request: Request, context: { params: Promise<{ id: string }> }) => {
    const viewer = requireRole(request, ANALYST_ONLY);
    const { id } = await context.params;
    return ok(evidencePackSchema.parse(createEvidencePack(id, viewer)), {
      status: 201,
    });
  },
);

// GET /api/command/cases/[id]/evidence-pack: the latest pack. Reading it adds a "viewed"
// custody event. With ?export=json or ?export=pdf it adds an "exported" event instead,
// and export=json also asks the browser to save the file.
export const GET = handle(
  "command/cases/[id]/evidence-pack",
  async (request: Request, context: { params: Promise<{ id: string }> }) => {
    const viewer = requireRole(request, CASE_READERS);
    const { id } = await context.params;
    const format = new URL(request.url).searchParams.get("export");
    const exporting = format === "json" || format === "pdf";
    const pack = readEvidencePack(
      id,
      viewer,
      exporting ? "exported" : "viewed",
      exporting
        ? format === "pdf"
          ? "Printed to PDF"
          : "Downloaded as JSON"
        : null,
    );
    return ok(evidencePackSchema.parse(pack), {
      headers:
        format === "json"
          ? { "content-disposition": `attachment; filename="${pack.id}.json"` }
          : undefined,
    });
  },
);
