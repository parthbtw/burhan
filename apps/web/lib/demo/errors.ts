import type { ErrorCode } from "@/lib/contracts";

// Thrown by the demo services. Route handlers turn it into the error envelope
// of the API. The message is plain English and safe to show.
export class DemoError extends Error {
  readonly code: ErrorCode;
  constructor(code: ErrorCode, message: string) {
    super(message);
    this.name = "DemoError";
    this.code = code;
  }
}

export const notFound = (what: string) =>
  new DemoError("NOT_FOUND", `${what} was not found.`);

export const invalid = (message: string) =>
  new DemoError("VALIDATION_ERROR", message);
