import { ok } from "@/lib/api";
import { directoryEntitySchema } from "@/lib/contracts";
import { getDirectoryEntity } from "@/lib/demo/directory";
import { handle } from "@/lib/demo/http";

// GET /api/directory/[slug]: one entity with its official channels, sources, and dates.
export const GET = handle(
  "directory/[slug]",
  async (_request: Request, context: { params: Promise<{ slug: string }> }) => {
    const { slug } = await context.params;
    return ok(directoryEntitySchema.parse(getDirectoryEntity(slug)));
  },
);
