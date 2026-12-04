// Shared enums and helpers for every Burhan contract.
// The engine side mirrors these in services/engine/burhan_engine/schemas.py.
// Any change here must update the pydantic models, and the contract tests.
import { z } from "zod";

export const verdictSchema = z.enum([
  "verified_official",
  "suspicious",
  "confirmed_fake",
  "not_verified",
]);
export type Verdict = z.infer<typeof verdictSchema>;

export const severitySchema = z.enum(["low", "medium", "high", "critical"]);
export type Severity = z.infer<typeof severitySchema>;

export const confidenceSchema = z.enum(["low", "medium", "high"]);
export type Confidence = z.infer<typeof confidenceSchema>;

export const languageSchema = z.enum(["en", "ar"]);
export type Language = z.infer<typeof languageSchema>;

export const inputTypeSchema = z.enum([
  "link",
  "sms",
  "email",
  "phone",
  "sender_id",
  "social",
  "app",
]);
export type InputType = z.infer<typeof inputTypeSchema>;

export const channelTypeSchema = z.enum([
  "domain",
  "website_url",
  "email_domain",
  "sms_sender_id",
  "phone_number",
  "social_account",
  "mobile_app",
  "payment_page",
]);

export const indicatorTypeSchema = z.enum([
  "domain",
  "url",
  "ip",
  "phone",
  "sms_sender",
  "email",
  "iban",
  "payment_link",
  "social_handle",
  "mobile_app",
  "registrar",
  "hosting_provider",
  "nameserver",
  "template_hash",
]);
export type IndicatorType = z.infer<typeof indicatorTypeSchema>;

export const indicatorStatusSchema = z.enum([
  "unknown",
  "suspicious",
  "confirmed_fake",
  "official",
  "benign",
  "neutralized",
]);

export const signalSourceSchema = z.enum([
  "citizen_report",
  "contact_centre",
  "threat_feed",
  "engine_detection",
  "lookalike_watch",
  "seal_alert",
]);

export const caseStatusSchema = z.enum([
  "new",
  "triage",
  "verified",
  "action",
  "monitoring",
  "closed",
]);

export const takedownStatusSchema = z.enum([
  "draft",
  "pending_approval",
  "sent",
  "received",
  "in_progress",
  "action_taken",
  "cant_act",
  "need_info",
  "escalated",
  "resolved",
]);

export const takedownRequestTypeSchema = z.enum([
  "remove_site",
  "suspend_domain",
  "block_sender",
  "block_number",
  "freeze_account",
  "remove_account",
  "delist_app",
]);

export const partnerTypeSchema = z.enum([
  "telecom",
  "registry",
  "registrar",
  "hosting",
  "platform",
  "bank",
  "payment",
  "app_store",
  "other",
]);

export const lookalikeRiskSchema = z.enum([
  "unregistered",
  "watch",
  "warning",
  "critical",
]);

export const demoRoleSchema = z.enum([
  "analyst",
  "legal",
  "comms",
  "partner",
  "admin",
]);

export const redFlagCategorySchema = z.enum([
  "urgency",
  "threat_penalty",
  "reward_lure",
  "payment_request",
  "credential_request",
  "suspicious_link",
  "lookalike_domain",
  "sender_mismatch",
  "unofficial_channel",
  "shortened_link",
  "hidden_characters",
  "seal_missing",
  "seal_mismatch",
]);
export type RedFlagCategory = z.infer<typeof redFlagCategorySchema>;

export const techniqueSchema = z.enum([
  "typo",
  "homoglyph",
  "tld_swap",
  "combosquat",
  "subdomain_abuse",
  "transliteration",
  "hyphenation",
]);

export const bilingualSchema = z.object({ en: z.string(), ar: z.string() });
export type Bilingual = z.infer<typeof bilingualSchema>;

// Timestamps travel as ISO 8601 strings.
export const timestampSchema = z.string().min(1);

export const errorCodeSchema = z.enum([
  "VALIDATION_ERROR",
  "NOT_FOUND",
  "RATE_LIMITED",
  "ENGINE_UNAVAILABLE",
  "LLM_UNAVAILABLE",
  "FORBIDDEN_ROLE",
  "DEMO_ONLY",
  "INTERNAL",
]);
export type ErrorCode = z.infer<typeof errorCodeSchema>;

export const errorEnvelopeSchema = z.object({
  error: z.object({ code: errorCodeSchema, message: z.string() }),
});

export function envelope<T extends z.ZodType>(data: T) {
  return z.object({ data });
}

// Input limits.
export const MAX_TEXT_LENGTH = 5000;
export const MAX_URL_LENGTH = 2048;
