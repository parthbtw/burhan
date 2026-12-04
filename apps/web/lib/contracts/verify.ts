// Contracts for the public Verify API.
import { z } from "zod";
import {
  bilingualSchema,
  channelTypeSchema,
  confidenceSchema,
  indicatorStatusSchema,
  indicatorTypeSchema,
  inputTypeSchema,
  languageSchema,
  MAX_TEXT_LENGTH,
  redFlagCategorySchema,
  severitySchema,
  timestampSchema,
  verdictSchema,
} from "./common";

// POST /api/verify/seal

export const sealResultSchema = z.enum([
  "valid_match",
  "valid_code_only",
  "text_mismatch",
  "sender_mismatch",
  "expired",
  "revoked",
  "unknown",
  "no_seal_gov_claim",
]);
export type SealResult = z.infer<typeof sealResultSchema>;

export const sealVerifyRequestSchema = z.object({
  code: z.string().min(8).max(20),
  text: z.string().max(MAX_TEXT_LENGTH).optional(),
  sender: z.string().max(100).optional(),
  // Used only to compute a hash in memory. Never stored.
  recipient: z.string().max(20).optional(),
});
export type SealVerifyRequest = z.infer<typeof sealVerifyRequestSchema>;

export const sealVerifyResponseSchema = z.object({
  result: sealResultSchema,
  verdict: verdictSchema,
  title: bilingualSchema,
  message: bilingualSchema,
  entity: z.object({ slug: z.string(), name: bilingualSchema }).nullable(),
  sender_id: z.string().nullable(),
  original_text: z.string().nullable(),
  issued_at: timestampSchema.nullable(),
  expires_at: timestampSchema.nullable(),
});
export type SealVerifyResponse = z.infer<typeof sealVerifyResponseSchema>;

// POST /api/verify/check

export const checkRequestSchema = z.object({
  text: z.string().trim().min(1).max(MAX_TEXT_LENGTH),
  input_type: inputTypeSchema.optional(),
  claimed_sender: z.string().max(100).optional(),
  language: languageSchema.optional(),
});
export type CheckRequest = z.infer<typeof checkRequestSchema>;

export const highlightSchema = z.object({
  start: z.number().int().nonnegative(),
  end: z.number().int().nonnegative(),
  text: z.string(),
  category: redFlagCategorySchema,
  severity: severitySchema,
  explanation: bilingualSchema,
});
export type Highlight = z.infer<typeof highlightSchema>;

export const officialAlternativeSchema = z.object({
  entity_slug: z.string(),
  channel_type: channelTypeSchema,
  value: z.string(),
  label: bilingualSchema,
  source_url: z.string().nullable().default(null),
  is_placeholder: z.boolean().default(false),
});

export const checkResultSchema = z.object({
  check_id: z.string(),
  input_type: inputTypeSchema,
  // The text the user checked, echoed back so highlights can be drawn. Not stored server-side.
  text: z.string(),
  verdict: verdictSchema,
  risk_score: z.number().min(0).max(1),
  confidence: confidenceSchema,
  title: bilingualSchema,
  summary: bilingualSchema,
  reasons: z
    .array(z.object({ code: z.string(), en: z.string(), ar: z.string() }))
    .min(1)
    .max(5),
  highlights: z.array(highlightSchema),
  official_alternative: officialAlternativeSchema.nullable(),
  seal: sealVerifyResponseSchema.nullable(),
  case_ref: z.string().nullable(),
  indicators: z.array(
    z.object({
      type: indicatorTypeSchema,
      value: z.string(),
      status: indicatorStatusSchema,
    }),
  ),
  model_versions: z.object({
    url: z.string().nullable(),
    message: z.string().nullable(),
  }),
  // Added with the demo store. All three default to null so older fixtures still parse.
  // risk_band tells "Suspicious (high risk)" apart from "Suspicious".
  risk_band: z
    .enum(["suspicious_high", "suspicious", "not_verified"])
    .nullable()
    .default(null),
  // Set only for confirmed_fake: when a human confirmed the matching indicator.
  confirmed_at: timestampSchema.nullable().default(null),
  // Citizen reports already linked to the matching case, if any.
  report_count: z.number().int().nonnegative().nullable().default(null),
});
export type CheckResult = z.infer<typeof checkResultSchema>;

// POST /api/verify/check?stream=1 answers with newline-delimited JSON, one event per line.
export const CHECK_STEP_IDS = [
  "read",
  "registry",
  "address",
  "reports",
  "reasons",
] as const;
export const checkStepIdSchema = z.enum(CHECK_STEP_IDS);
export type CheckStepId = z.infer<typeof checkStepIdSchema>;

export const checkStreamEventSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("step"),
    id: checkStepIdSchema,
    status: z.enum(["started", "done"]),
  }),
  z.object({ type: z.literal("result"), data: checkResultSchema }),
  z.object({
    type: z.literal("error"),
    error: z.object({ code: z.string(), message: z.string() }),
  }),
]);
export type CheckStreamEvent = z.infer<typeof checkStreamEventSchema>;

// POST /api/verify/report

export const reportRequestSchema = z.object({
  check_id: z.string().optional(),
  text: z.string().trim().min(1).max(MAX_TEXT_LENGTH),
  input_type: inputTypeSchema.optional(),
  claimed_sender: z.string().max(100).optional(),
  consent: z.literal(true),
  anonymous: z.boolean().default(true),
  contact: z.string().max(200).optional(),
  language: languageSchema.optional(),
});
export type ReportRequest = z.input<typeof reportRequestSchema>;

export const reportResponseSchema = z.object({
  tracking_code: z.string(),
  case_ref: z.string().nullable(),
  report_count: z.number().int().positive().nullable(),
});
export type ReportResponse = z.infer<typeof reportResponseSchema>;

// POST /api/verify/feedback ("Was this result right?"). No contact data, ever.

export const feedbackRequestSchema = z.object({
  check_id: z.string().min(1).max(100),
  verdict: verdictSchema,
  choice: z.enum(["genuine", "scam", "other"]),
  note: z.string().trim().max(500).optional(),
  // Stored only when the user chooses to send the checked text along.
  text: z.string().trim().min(1).max(MAX_TEXT_LENGTH).optional(),
});
export type FeedbackRequest = z.infer<typeof feedbackRequestSchema>;

export const feedbackResponseSchema = z.object({
  feedback_id: z.string(),
  received_at: timestampSchema,
});
export type FeedbackResponse = z.infer<typeof feedbackResponseSchema>;

// GET /api/seal/jwks

export const jwksResponseSchema = z.object({
  keys: z.array(z.record(z.string(), z.unknown())),
});

// GET /api/directory and GET /api/directory/[slug]

export const directoryChannelSchema = z.object({
  channel_type: channelTypeSchema,
  value: z.string(),
  display_value: z.string(),
  platform: z.string().nullable(),
  source_url: z.string().nullable(),
  verified_at: timestampSchema.nullable(),
  is_placeholder: z.boolean(),
});

export const directoryEntitySummarySchema = z.object({
  slug: z.string(),
  name: bilingualSchema,
  emirate: z.string().nullable(),
  website_url: z.string().nullable(),
  seal_adopted: z.boolean(),
});

export const directorySearchResponseSchema = z.object({
  entities: z.array(directoryEntitySummarySchema),
});

export const directoryEntitySchema = directoryEntitySummarySchema.extend({
  source_url: z.string().nullable(),
  verified_at: timestampSchema.nullable(),
  channels: z.array(directoryChannelSchema),
});
export type DirectoryEntity = z.infer<typeof directoryEntitySchema>;

// GET /api/alerts

export const publicAlertSchema = z.object({
  id: z.string(),
  title: bilingualSchema,
  body: bilingualSchema,
  emirate: z.string().nullable(),
  service: z.string().nullable(),
  published_at: timestampSchema,
});
export type PublicAlert = z.infer<typeof publicAlertSchema>;

export const alertsResponseSchema = z.object({
  alerts: z.array(publicAlertSchema),
});

// POST /api/ask (request only; the answer is streamed text)

export const askRequestSchema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().max(MAX_TEXT_LENGTH),
      }),
    )
    .min(1)
    .max(30),
  language: languageSchema.optional(),
  // Optional: the check result the user is looking at, so the answer can refer to it.
  // It is used for this answer only and is not stored.
  check_result: checkResultSchema.optional(),
});
export type AskRequest = z.infer<typeof askRequestSchema>;
