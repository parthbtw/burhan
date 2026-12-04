import "server-only";
// Burhan Seal against the demo store: issue a code, verify a code, keep the verification
// log (hashes only), and raise a seal_alert signal when failed attempts repeat.
import type {
  SealIssueRequest,
  SealResult,
  SealVerifyResponse,
} from "@/lib/contracts";
import type { z } from "zod";
import type { sealRecordSchema, sealsResponseSchema } from "@/lib/contracts";
import { demoConfig } from "@/lib/demo/config";
import { DemoError, invalid } from "@/lib/demo/errors";
import { takeRateLimit } from "@/lib/demo/rate-limit";
import { getStore, mutate, nextId } from "@/lib/demo/store";
import type { SealRow } from "@/lib/demo/types";
import {
  normalizeRecipient,
  recipientHash,
  sealMessageHash,
  sha256Hex,
} from "./canonical";
import {
  formatSealCode,
  generateSealCode,
  normalizeSealCode,
  sealLine,
} from "./code";
import { sealCopy } from "./messages";
import { evaluateSeal, SEAL_FAILURE_RESULTS, sealVerdict } from "./verify";

export const SEAL_VERIFY_LIMIT_PER_MINUTE = 10;
export const SEAL_DEFAULT_LIFETIME_DAYS = 30;
// This many unknown or mismatched attempts for one code within an hour raise an alert.
export const SEAL_ALERT_THRESHOLD = 3;
const ALERT_WINDOW_MS = 60 * 60_000;
const ALERT_RESULTS: SealResult[] = [
  "unknown",
  "text_mismatch",
  "sender_mismatch",
];

type SealRecord = z.infer<typeof sealRecordSchema>;
type SealsResponse = z.infer<typeof sealsResponseSchema>;

// Section 11.2: at most 10 verifications per minute per IP address.
export function enforceSealRateLimit(
  ipKey: string,
  now: Date = new Date(),
): void {
  const result = takeRateLimit(
    "seal-verify",
    ipKey,
    SEAL_VERIFY_LIMIT_PER_MINUTE,
    60_000,
    now,
  );
  if (!result.allowed) {
    throw new DemoError(
      "RATE_LIMITED",
      `Too many code checks. Please try again in ${result.retryAfterSeconds} seconds.`,
    );
  }
}

export interface SealVerifyInput {
  code: string;
  text?: string | null;
  sender?: string | null;
  // Used only to compute a keyed hash in memory. Never stored, never logged.
  recipient?: string | null;
}

export function verifySealCode(
  input: SealVerifyInput,
  now: Date = new Date(),
  // log: false is for internal re-checks (for example when a report repeats a check),
  // so one user action is never counted twice.
  options: { log?: boolean } = {},
): SealVerifyResponse {
  const store = getStore();
  const normalized = normalizeSealCode(input.code);
  const codeInput =
    normalized ??
    input.code
      .replace(/[^0-9A-Za-z]/g, "")
      .toUpperCase()
      .slice(0, 16);
  const seal = normalized
    ? (store.seals.find((row) => row.code === normalized) ?? null)
    : null;

  const text = input.text?.trim() ? input.text : null;
  const textHash = text ? sealMessageHash(text) : null;
  const sender = input.sender?.trim() ? input.sender.trim() : null;
  const pepper = demoConfig.sealRecipientPepper;
  const recipient = input.recipient
    ? normalizeRecipient(input.recipient)
    : null;
  const recipientKeyed =
    recipient && pepper ? recipientHash(recipient, pepper) : null;

  const result = evaluateSeal(
    seal,
    { textHash, sender, recipientHash: recipientKeyed },
    now,
  );

  if (options.log !== false)
    mutate((draft) => {
      draft.sealVerifications.push({
        id: nextId("sv"),
        seal_id: seal?.id ?? null,
        code_input: codeInput,
        result,
        text_hash: textHash,
        sender_input: sender,
        created_at: now.toISOString(),
      });
      if (seal) {
        seal.verify_count += 1;
        seal.last_verified_at = now.toISOString();
      }
      if (ALERT_RESULTS.includes(result)) raiseSealAlert(codeInput, now);
    });

  const entityRow = seal
    ? store.entities.find((row) => row.id === seal.entity_id)
    : undefined;
  const entity = entityRow
    ? {
        slug: entityRow.slug,
        name: { en: entityRow.short_name_en, ar: entityRow.short_name_ar },
      }
    : null;
  const showOriginal =
    result === "valid_match" ||
    result === "valid_code_only" ||
    result === "text_mismatch" ||
    result === "sender_mismatch";
  const copy = sealCopy(result, entity?.name ?? null);
  return {
    result,
    verdict: sealVerdict(result),
    title: copy.title,
    message: copy.message,
    entity,
    sender_id: seal?.sender_id ?? null,
    original_text: seal && showOriginal ? seal.display_text : null,
    issued_at: seal?.issued_at ?? null,
    expires_at: seal?.expires_at ?? null,
  };
}

// Called inside a mutation. One alert per code per day is enough for the inbox.
function raiseSealAlert(codeInput: string, now: Date): void {
  const store = getStore();
  const since = now.getTime() - ALERT_WINDOW_MS;
  const attempts = store.sealVerifications.filter(
    (row) =>
      row.code_input === codeInput &&
      ALERT_RESULTS.includes(row.result) &&
      new Date(row.created_at).getTime() >= since,
  ).length;
  if (attempts < SEAL_ALERT_THRESHOLD) return;
  const marker = sha256Hex(`seal_alert:${codeInput}`);
  const dayAgo = now.getTime() - 24 * 60 * 60_000;
  const already = store.signals.some(
    (row) =>
      row.source === "seal_alert" &&
      row.content_hash === marker &&
      new Date(row.created_at).getTime() >= dayAgo,
  );
  if (already) return;
  store.signals.push({
    id: nextId("sig"),
    source: "seal_alert",
    channel_type: null,
    content_hash: marker,
    content_redacted: `Repeated failed Burhan Seal checks for code ${formatSealCode(codeInput)}: ${attempts} attempts in the last hour.`,
    language: "en",
    sender_input: null,
    verdict_at_submit: "suspicious",
    risk_score: null,
    anonymous: true,
    consent: true,
    contact_provided: false,
    tracking_code: null,
    case_id: null,
    indicator_ids: [],
    is_demo: true,
    created_at: now.toISOString(),
  });
}

function effectiveStatus(seal: SealRow, now: Date): SealRecord["status"] {
  if (seal.status === "revoked") return "revoked";
  return new Date(seal.expires_at).getTime() <= now.getTime()
    ? "expired"
    : "active";
}

export function toSealRecord(
  seal: SealRow,
  now: Date = new Date(),
): SealRecord {
  const entity = getStore().entities.find((row) => row.id === seal.entity_id);
  return {
    id: seal.id,
    code: formatSealCode(seal.code),
    entity_slug: entity?.slug ?? "",
    channel: seal.channel,
    sender_id: seal.sender_id,
    display_text: seal.display_text,
    sealed_text: seal.sealed_text,
    issued_at: seal.issued_at,
    expires_at: seal.expires_at,
    status: effectiveStatus(seal, now),
    verify_count: seal.verify_count,
  };
}

export function issueSeal(
  input: SealIssueRequest,
  issuedBy: string,
  now: Date = new Date(),
): SealRecord {
  const store = getStore();
  const entity = store.entities.find((row) => row.slug === input.entity_slug);
  if (!entity) throw invalid("This entity is not in the Registry.");
  if (!entity.seal_adopted) {
    throw invalid("This entity has not adopted the Burhan Seal.");
  }
  const language = input.language ?? "en";
  const channel = input.channel ?? "sms";

  let recipient_hash: string | null = null;
  if (input.recipient?.trim()) {
    const recipient = normalizeRecipient(input.recipient);
    if (!recipient) throw invalid("The recipient must be a UAE phone number.");
    const pepper = demoConfig.sealRecipientPepper;
    if (!pepper) {
      throw invalid(
        "Recipient binding is not set up on this server (SEAL_RECIPIENT_PEPPER is missing).",
      );
    }
    recipient_hash = recipientHash(recipient, pepper);
  }

  let code = generateSealCode();
  while (store.seals.some((row) => row.code === code))
    code = generateSealCode();

  const row: SealRow = {
    id: `seal-${code}`,
    code,
    entity_id: entity.id,
    channel,
    sender_id: input.sender_id.trim(),
    display_text: input.text,
    sealed_text: `${input.text}\n${sealLine(code, language)}`,
    message_hash: sealMessageHash(input.text),
    recipient_hash,
    issued_by: issuedBy,
    issued_at: now.toISOString(),
    expires_at: new Date(
      now.getTime() + SEAL_DEFAULT_LIFETIME_DAYS * 24 * 60 * 60_000,
    ).toISOString(),
    status: "active",
    verify_count: 0,
    last_verified_at: null,
    is_demo: true,
  };
  mutate((draft) => {
    draft.seals.push(row);
  });
  return toSealRecord(row, now);
}

export function listSeals(now: Date = new Date()): SealsResponse {
  const store = getStore();
  const byNewest = <T extends { created_at?: string; issued_at?: string }>(
    a: T,
    b: T,
  ) =>
    (b.created_at ?? b.issued_at ?? "").localeCompare(
      a.created_at ?? a.issued_at ?? "",
    );
  return {
    seals: [...store.seals].sort(byNewest).map((row) => toSealRecord(row, now)),
    fake_attempts: store.sealVerifications
      .filter((row) => SEAL_FAILURE_RESULTS.includes(row.result))
      .sort(byNewest)
      .map((row) => ({
        id: row.id,
        code_input: formatSealCode(row.code_input),
        result: row.result,
        created_at: row.created_at,
      })),
  };
}
