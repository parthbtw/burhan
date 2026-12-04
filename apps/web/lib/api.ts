import { NextResponse } from "next/server";
import type { ErrorCode } from "@/lib/contracts";

// Response envelope: {"data": ...} on success, {"error": {code, message}} on failure.
const statusByCode: Record<ErrorCode, number> = {
  VALIDATION_ERROR: 400,
  NOT_FOUND: 404,
  RATE_LIMITED: 429,
  ENGINE_UNAVAILABLE: 502,
  LLM_UNAVAILABLE: 502,
  FORBIDDEN_ROLE: 403,
  DEMO_ONLY: 403,
  INTERNAL: 500,
};

export function ok<T>(data: T, init?: ResponseInit) {
  return NextResponse.json({ data }, init);
}

export function fail(code: ErrorCode, message: string) {
  return NextResponse.json(
    { error: { code, message } },
    { status: statusByCode[code] },
  );
}
