import { ok } from "@/lib/api";
import {
  registryChannelSchema,
  registryCreateRequestSchema,
  registryResponseSchema,
  registryUpdateRequestSchema,
} from "@/lib/contracts";
import { ANALYST_ONLY, requireRole } from "@/lib/demo/access";
import { handle, readJson } from "@/lib/demo/http";
import {
  addRegistryChannel,
  listRegistry,
  updateRegistryChannel,
} from "@/lib/demo/registry";

// GET /api/command/registry: every official channel with its entity, owner, and source.
export const GET = handle("command/registry", (request: Request) => {
  requireRole(request, ANALYST_ONLY);
  return ok(registryResponseSchema.parse({ channels: listRegistry() }));
});

// POST /api/command/registry: add a channel. Without a source and a date it is a placeholder.
export const POST = handle("command/registry", async (request: Request) => {
  const viewer = requireRole(request, ANALYST_ONLY);
  const input = await readJson(request, registryCreateRequestSchema);
  return ok(registryChannelSchema.parse(addRegistryChannel(input, viewer)), {
    status: 201,
  });
});

// PATCH /api/command/registry: edit a channel or change its lifecycle status.
export const PATCH = handle("command/registry", async (request: Request) => {
  const viewer = requireRole(request, ANALYST_ONLY);
  const input = await readJson(request, registryUpdateRequestSchema);
  return ok(registryChannelSchema.parse(updateRegistryChannel(input, viewer)));
});
