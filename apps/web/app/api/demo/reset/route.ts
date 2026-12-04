import { timingSafeEqual } from "node:crypto";
import { ok } from "@/lib/api";
import {
  demoResetRequestSchema,
  demoResetResponseSchema,
} from "@/lib/contracts";
import { requireDemoMode } from "@/lib/demo/access";
import { demoConfig } from "@/lib/demo/config";
import { resetDemoData } from "@/lib/demo/data";
import { DemoError } from "@/lib/demo/errors";
import { handle, readJson } from "@/lib/demo/http";

function sameToken(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

// POST /api/demo/reset: restore the seed state on the active backend (only is_demo rows are
// touched). Needs the DEMO_RESET_TOKEN. Server code can call resetDemoData() from
// lib/demo/data directly instead.
export const POST = handle("demo/reset", async (request: Request) => {
  requireDemoMode();
  const input = await readJson(
    request,
    demoResetRequestSchema,
    "Send the reset token.",
  );
  const expected = demoConfig.resetToken;
  if (!expected) {
    throw new DemoError(
      "DEMO_ONLY",
      "DEMO_RESET_TOKEN is not set on this server. Run pnpm secrets:gen.",
    );
  }
  if (!sameToken(input.token, expected)) {
    throw new DemoError("FORBIDDEN_ROLE", "The reset token is not valid.");
  }
  const state = await resetDemoData();
  return ok(
    demoResetResponseSchema.parse({
      reset: true,
      seeded_at: state.seeded_at,
      version: state.version,
    }),
  );
});
