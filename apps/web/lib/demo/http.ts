import "server-only";
// Shared plumbing for the route handlers: JSON parsing with zod, the error envelope,
// and rate limits. No message text is ever logged.
import type { z } from "zod";
import { fail } from "@/lib/api";
import { logger } from "@/lib/logger";
import { withDemoData } from "./data";
import { DemoError } from "./errors";
import { clientKey, takeRateLimit } from "./rate-limit";

export function errorResponse(error: unknown, route: string): Response {
  if (error instanceof DemoError) return fail(error.code, error.message);
  logger.error("route failed", {
    route,
    error: error instanceof Error ? error.name : "unknown",
  });
  return fail("INTERNAL", "Something went wrong. Please try again.");
}

// Wraps a route handler so thrown DemoErrors become the error envelope, and runs it with the
// demo data loaded from the active backend (lib/demo/data.ts). On the database backend the
// rows the handler changes are saved before the response goes out.
export function handle<Context>(
  route: string,
  handler: (request: Request, context: Context) => Promise<Response> | Response,
) {
  return async (request: Request, context: Context): Promise<Response> => {
    try {
      return await withDemoData(async () => handler(request, context));
    } catch (error) {
      return errorResponse(error, route);
    }
  };
}

export async function readJson<Schema extends z.ZodType>(
  request: Request,
  schema: Schema,
  friendly?: string,
): Promise<z.infer<Schema>> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw new DemoError("VALIDATION_ERROR", "The request body must be JSON.");
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const where = issue?.path.length ? issue.path.join(".") : "body";
    throw new DemoError(
      "VALIDATION_ERROR",
      friendly ??
        `The request is not valid (${where}): ${issue?.message ?? "check the fields"}.`,
    );
  }
  return parsed.data;
}

// Like readJson, for routes where the body is optional.
export async function readOptionalJson<Schema extends z.ZodType>(
  request: Request,
  schema: Schema,
): Promise<z.infer<Schema>> {
  const text = await request.text();
  let body: unknown = {};
  if (text.trim()) {
    try {
      body = JSON.parse(text);
    } catch {
      throw new DemoError("VALIDATION_ERROR", "The request body must be JSON.");
    }
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new DemoError("VALIDATION_ERROR", "The request is not valid.");
  }
  return parsed.data;
}

export function enforceRateLimit(
  request: Request,
  scope: string,
  limitPerMinute: number,
): void {
  const result = takeRateLimit(
    scope,
    clientKey(request),
    limitPerMinute,
    60_000,
  );
  if (!result.allowed) {
    throw new DemoError(
      "RATE_LIMITED",
      `Too many requests. Please try again in ${result.retryAfterSeconds} seconds.`,
    );
  }
}

export const NO_STORE = { "cache-control": "no-store" } as const;
