import { ok } from "@/lib/api";
import { directorySearchResponseSchema } from "@/lib/contracts";
import { searchDirectory } from "@/lib/demo/directory";
import { handle } from "@/lib/demo/http";

// GET /api/directory?q=: search the Official Directory. An empty query lists every entity.
export const GET = handle("directory", (request: Request) => {
  const query = new URL(request.url).searchParams.get("q");
  return ok(directorySearchResponseSchema.parse(searchDirectory(query)));
});
