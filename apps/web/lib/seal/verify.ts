// The Burhan Seal decision table as a pure function.
import type { SealResult, Verdict } from "@/lib/contracts";

export interface SealFacts {
  sender_id: string;
  message_hash: string;
  recipient_hash: string | null;
  expires_at: string;
  status: "active" | "revoked";
}

export interface SealCheckInput {
  // Hash of the canonical message text, or null when the user gave only the code.
  textHash: string | null;
  sender: string | null;
  // Keyed hash of the recipient number, or null when none was given.
  recipientHash: string | null;
}

export function sameSender(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

export function evaluateSeal(
  seal: SealFacts | null,
  input: SealCheckInput,
  now: Date,
): SealResult {
  if (!seal) return "unknown";
  if (seal.status === "revoked") return "revoked";
  if (new Date(seal.expires_at).getTime() <= now.getTime()) return "expired";
  if (input.textHash !== null && input.textHash !== seal.message_hash) {
    return "text_mismatch";
  }
  // A seal bound to one recipient does not match when it is shown for another number.
  // The table has no separate state for this, so it reports as "does not match".
  if (
    seal.recipient_hash !== null &&
    input.recipientHash !== null &&
    input.recipientHash !== seal.recipient_hash
  ) {
    return "text_mismatch";
  }
  if (input.sender && !sameSender(input.sender, seal.sender_id)) {
    return "sender_mismatch";
  }
  return input.textHash === null ? "valid_code_only" : "valid_match";
}

// A valid code without the message proves the code only, never the message in the user's hand,
// so it is shown as "not verified" with the original message to compare.
export function sealVerdict(result: SealResult): Verdict {
  if (result === "valid_match") return "verified_official";
  if (result === "valid_code_only") return "not_verified";
  return "suspicious";
}

export const SEAL_FAILURE_RESULTS: readonly SealResult[] = [
  "text_mismatch",
  "sender_mismatch",
  "expired",
  "revoked",
  "unknown",
];
