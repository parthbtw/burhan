// Contracts for the Command, partner, and demo APIs.
import { z } from "zod";
import {
  bilingualSchema,
  caseStatusSchema,
  channelTypeSchema,
  demoRoleSchema,
  indicatorStatusSchema,
  indicatorTypeSchema,
  lookalikeRiskSchema,
  partnerTypeSchema,
  severitySchema,
  signalSourceSchema,
  takedownRequestTypeSchema,
  takedownStatusSchema,
  timestampSchema,
  verdictSchema,
} from "./common";
import {
  graphEdgeSchema,
  graphNodeSchema,
  investigationEventSchema,
  investigationReportSchema,
} from "./engine";

// GET /api/demo/view-as

export const demoUserSchema = z.object({
  id: z.string(),
  display_name: z.string(),
  role: demoRoleSchema,
  partner_id: z.string().nullable(),
  partner_name: z.string().nullable(),
  // Added with the demo store: job title and avatar initials.
  title: z.string().nullable().default(null),
  initials: z.string().nullable().default(null),
});
export type DemoUser = z.infer<typeof demoUserSchema>;

export const viewAsResponseSchema = z.object({
  current: demoUserSchema,
  personas: z.array(demoUserSchema),
});
export const viewAsRequestSchema = z.object({ demo_user_id: z.string() });

// GET /api/command/kpis

export const kpiMetricSchema = z.object({
  current_median_hours: z.number().nullable(),
  baseline_median_hours: z.number(),
  reduction: z.number().nullable(),
  target_reduction: z.number(),
  baseline_note: z.string(),
  trend: z.array(
    z.object({ period: z.string(), median_hours: z.number().nullable() }),
  ),
});

export const kpisResponseSchema = z.object({
  time_to_identify: kpiMetricSchema,
  exposure_period: kpiMetricSchema,
  open_cases: z.number().int().nonnegative(),
  pending_takedowns: z.number().int().nonnegative(),
  partner_ack_median_hours: z.number().nullable(),
  // The "current" medians cover cases from this many days back.
  window_days: z.number().int().positive().default(28),
});
export type KpisResponse = z.infer<typeof kpisResponseSchema>;

// Indicators, signals, cases

export const indicatorSchema = z.object({
  id: z.string(),
  type: indicatorTypeSchema,
  value: z.string(),
  display_value: z.string(),
  status: indicatorStatusSchema,
  risk_score: z.number().nullable(),
  first_seen_at: timestampSchema.nullable(),
  neutralized_at: timestampSchema.nullable(),
});
export type Indicator = z.infer<typeof indicatorSchema>;

export const signalSchema = z.object({
  id: z.string(),
  source: signalSourceSchema,
  channel_type: channelTypeSchema.nullable(),
  content_redacted: z.string().nullable(),
  language: z.string().nullable(),
  verdict_at_submit: verdictSchema.nullable(),
  risk_score: z.number().nullable(),
  indicators: z.array(
    indicatorSchema.pick({ id: true, type: true, display_value: true }),
  ),
  case_id: z.string().nullable(),
  case_ref: z.string().nullable(),
  created_at: timestampSchema,
});
export type Signal = z.infer<typeof signalSchema>;

export const signalsResponseSchema = z.object({
  signals: z.array(signalSchema),
  total: z.number().int(),
});

// GET /api/command/feedback (answers to "Was this result right?" in Verify)

export const feedbackRecordSchema = z.object({
  id: z.string(),
  check_id: z.string(),
  verdict: verdictSchema,
  choice: z.enum(["genuine", "scam", "other"]),
  note: z.string().nullable(),
  text: z.string().nullable(),
  created_at: timestampSchema,
});
export type FeedbackRecord = z.infer<typeof feedbackRecordSchema>;

export const feedbackListResponseSchema = z.object({
  feedback: z.array(feedbackRecordSchema),
  total: z.number().int(),
});

export const caseSummarySchema = z.object({
  id: z.string(),
  ref: z.string(),
  title: z.string(),
  status: caseStatusSchema,
  severity: severitySchema,
  risk_score: z.number().nullable(),
  report_count: z.number().int().nonnegative(),
  owner_name: z.string().nullable(),
  impersonated_entity: z
    .object({ slug: z.string(), name: bilingualSchema })
    .nullable(),
  first_seen_at: timestampSchema.nullable(),
  first_live_at: timestampSchema.nullable(),
  identified_at: timestampSchema.nullable(),
  neutralized_at: timestampSchema.nullable(),
  sla_due_at: timestampSchema.nullable(),
  updated_at: timestampSchema,
});
export type CaseSummary = z.infer<typeof caseSummarySchema>;

export const casesResponseSchema = z.object({
  cases: z.array(caseSummarySchema),
});

export const caseEventSchema = z.object({
  id: z.string(),
  actor_role: z.string(),
  actor_name: z.string(),
  event_type: z.enum([
    "status_change",
    "comment",
    "assignment",
    "investigation",
    "evidence",
    "takedown",
    "alert",
  ]),
  from_status: caseStatusSchema.nullable(),
  to_status: caseStatusSchema.nullable(),
  note: z.string().nullable(),
  created_at: timestampSchema,
});

export const caseDetailSchema = caseSummarySchema.extend({
  summary: z.string().nullable(),
  indicators: z.array(
    indicatorSchema.extend({ role: z.enum(["primary", "related"]) }),
  ),
  events: z.array(caseEventSchema),
  latest_investigation_id: z.string().nullable(),
  latest_evidence_pack_id: z.string().nullable(),
});
export type CaseDetail = z.infer<typeof caseDetailSchema>;

export const caseStatusRequestSchema = z.object({
  to_status: caseStatusSchema,
  note: z.string().max(2000).optional(),
});
export const caseCommentRequestSchema = z.object({
  note: z.string().trim().min(1).max(2000),
});

// GET /api/command/cases/[id]/graph

export const graphResponseSchema = z.object({
  nodes: z.array(graphNodeSchema),
  edges: z.array(graphEdgeSchema),
});
export type GraphResponse = z.infer<typeof graphResponseSchema>;

// POST /api/command/investigations (the response is the engine event stream)

export const startInvestigationRequestSchema = z.object({
  target: z.string().min(1).max(2048),
  case_id: z.string().optional(),
  // Demo only: overrides REPLAY_SPEED for this run (0.1 plays ten times faster).
  replay_speed: z.number().min(0).max(5).optional(),
});

export const investigationSchema = z.object({
  id: z.string(),
  case_id: z.string().nullable(),
  target: z.string(),
  mode: z.enum(["live", "replay"]),
  status: z.enum(["running", "completed", "failed"]),
  report: investigationReportSchema.nullable(),
  started_at: timestampSchema,
  completed_at: timestampSchema.nullable(),
});
export type Investigation = z.infer<typeof investigationSchema>;

// GET /api/command/investigations/[id]: the stored run, so a reloaded page can redraw it.
export const investigationDetailSchema = investigationSchema.extend({
  events: z.array(investigationEventSchema),
  findings_applied_at: timestampSchema.nullable(),
});
export type InvestigationDetail = z.infer<typeof investigationDetailSchema>;

// POST /api/command/cases/[id]/findings: the analyst accepts the investigation report.
export const caseFindingsRequestSchema = z.object({
  investigation_id: z.string().optional(),
});
export const caseFindingsResponseSchema = z.object({
  case: caseDetailSchema,
  // Indicators this call added to the case. Empty when the findings were already accepted.
  added: z.array(indicatorSchema),
});

// POST /api/command/cases/[id]/evidence-pack

export const evidencePackSchema = z.object({
  id: z.string(),
  case_id: z.string(),
  version: z.number().int().positive(),
  sha256: z.string().length(64),
  content: z.record(z.string(), z.unknown()),
  created_by: z.string(),
  created_at: timestampSchema,
  custody: z.array(
    z.object({
      action: z.enum(["created", "viewed", "exported", "sent"]),
      actor: z.string(),
      sha256: z.string(),
      created_at: timestampSchema,
      note: z.string().nullable().default(null),
    }),
  ),
});
export type EvidencePack = z.infer<typeof evidencePackSchema>;

// Takedowns and the partner view

export const partnerSchema = z.object({
  id: z.string(),
  name: z.string(),
  partner_type: partnerTypeSchema,
  is_simulated: z.boolean(),
  on_burhan: z.boolean(),
  sla_hours: z.number().int().nullable(),
});

export const takedownPayloadSchema = z.object({
  requesting_entity: z.string(),
  why_fake: z.array(z.string()),
  evidence_pack_sha256: z.string().nullable(),
  urgency: severitySchema,
  response_deadline: timestampSchema.nullable(),
  contact: z.string(),
  // Never invent laws: this stays "to be confirmed" until the legal team defines it.
  legal_basis: z.string(),
});

export const takedownRequestSchema = z.object({
  id: z.string(),
  case_id: z.string(),
  case_ref: z.string(),
  partner: partnerSchema,
  indicator: indicatorSchema.pick({
    id: true,
    type: true,
    display_value: true,
    status: true,
  }),
  request_type: takedownRequestTypeSchema,
  status: takedownStatusSchema,
  payload: takedownPayloadSchema,
  evidence_pack_id: z.string().nullable(),
  approved_by: z.string().nullable(),
  sent_at: timestampSchema.nullable(),
  acknowledged_at: timestampSchema.nullable(),
  actioned_at: timestampSchema.nullable(),
  verified_offline_at: timestampSchema.nullable(),
  reason: z.string().nullable(),
  created_at: timestampSchema,
  // Added with the demo store. One request can cover several indicators
  // ("suspend 3 domains"): indicator is the main one, targets lists them all.
  targets: z
    .array(
      indicatorSchema.pick({
        id: true,
        type: true,
        display_value: true,
        status: true,
      }),
    )
    .default([]),
  // One line for lists, for example "Suspend 3 domains".
  summary: z.string().default(""),
});
export type TakedownRequest = z.infer<typeof takedownRequestSchema>;

export const takedownsResponseSchema = z.object({
  requests: z.array(takedownRequestSchema),
});

export const partnerRespondRequestSchema = z
  .object({
    action: z.enum(["received", "action_taken", "cant_act", "need_info"]),
    note: z.string().max(2000).optional(),
  })
  .refine((v) => v.action !== "cant_act" || Boolean(v.note?.trim()), {
    message: "A reason is required when the partner cannot act.",
    path: ["note"],
  });
export type PartnerRespondRequest = z.infer<typeof partnerRespondRequestSchema>;

export const takedownEventSchema = z.object({
  id: z.string(),
  actor_role: z.string(),
  actor_name: z.string(),
  event: z.string(),
  note: z.string().nullable(),
  created_at: timestampSchema,
});

// GET /api/partner/requests/[id] and POST /api/partner/requests/[id]/respond
export const partnerRequestDetailSchema = z.object({
  request: takedownRequestSchema,
  evidence_pack: evidencePackSchema.nullable(),
  events: z.array(takedownEventSchema),
});
export type PartnerRequestDetail = z.infer<typeof partnerRequestDetailSchema>;

// POST /api/command/cases/[id]/takedowns/send-all and POST /api/command/takedowns/[id]/send
export const takedownSendResponseSchema = z.object({
  requests: z.array(takedownRequestSchema),
  case: caseSummarySchema,
});

// Look-alike Watch

export const lookalikeDomainSchema = z.object({
  id: z.string(),
  entity_slug: z.string(),
  official_domain: z.string(),
  candidate: z.string(),
  fuzzer: z.string(),
  similarity: z.number().min(0).max(1),
  registered: z.boolean(),
  registered_at: timestampSchema.nullable(),
  registrar: z.string().nullable(),
  has_dns: z.boolean(),
  has_mx: z.boolean(),
  has_website: z.boolean(),
  has_cert: z.boolean(),
  page_title: z.string().nullable(),
  risk: lookalikeRiskSchema,
  defensive_flag: z.boolean(),
  status_history: z.array(
    z.object({
      at: timestampSchema,
      from: lookalikeRiskSchema.nullable(),
      to: lookalikeRiskSchema,
    }),
  ),
  last_checked_at: timestampSchema.nullable(),
  // When Look-alike Watch first listed this candidate (drives the "New today" feed).
  first_detected_at: timestampSchema.nullable().default(null),
  // True when the row comes from a live DNS and RDAP check, false for simulated demo data.
  live: z.boolean().default(false),
});
export type LookalikeDomain = z.infer<typeof lookalikeDomainSchema>;

export const lookalikesResponseSchema = z.object({
  lookalikes: z.array(lookalikeDomainSchema),
});

// POST /api/command/lookalikes/scan. live: true asks the engine for real DNS and RDAP checks;
// without it, or when the engine is unavailable or its live lookups are off, the scan is simulated.
export const lookalikeScanRequestSchema = z.object({
  live: z.boolean().default(false),
});
export type LookalikeScanRequest = z.input<typeof lookalikeScanRequestSchema>;

export const lookalikeScanResponseSchema = z.object({
  lookalikes: z.array(lookalikeDomainSchema),
  scanned: z.number().int().nonnegative(),
  changed: z.number().int().nonnegative(),
  simulated: z.boolean(),
  // Why a requested live scan fell back to the simulated one (null when it ran live or was not asked).
  fallback: z
    .enum(["engine_unavailable", "live_lookups_off"])
    .nullable()
    .default(null),
});
export type LookalikeScanResponse = z.infer<typeof lookalikeScanResponseSchema>;

// Registry

export const registryChannelSchema = z.object({
  id: z.string(),
  entity_slug: z.string(),
  entity_name: bilingualSchema,
  channel_type: channelTypeSchema,
  value: z.string(),
  display_value: z.string(),
  platform: z.string().nullable(),
  status: z.enum(["active", "delegated", "retired", "pending"]),
  owner_name: z.string().nullable(),
  owner_role: z.string().nullable(),
  source_url: z.string().nullable(),
  verified_at: timestampSchema.nullable(),
  is_placeholder: z.boolean(),
  renewal_due_at: timestampSchema.nullable(),
});
export type RegistryChannel = z.infer<typeof registryChannelSchema>;

export const registryResponseSchema = z.object({
  channels: z.array(registryChannelSchema),
});

// POST /api/command/registry
export const registryCreateRequestSchema = z.object({
  entity_slug: z.string().min(1),
  channel_type: channelTypeSchema,
  value: z.string().trim().min(1).max(300),
  display_value: z.string().trim().max(300).optional(),
  platform: z.string().max(100).optional(),
  owner_name: z.string().max(200).optional(),
  owner_role: z.string().max(200).optional(),
  // A channel without a source and a verification date is stored as a placeholder.
  source_url: z.string().max(2048).optional(),
  verified_at: timestampSchema.optional(),
  renewal_due_at: timestampSchema.optional(),
});
export type RegistryCreateRequest = z.infer<typeof registryCreateRequestSchema>;

// PATCH /api/command/registry (lifecycle actions and edits)
export const registryUpdateRequestSchema = z.object({
  id: z.string().min(1),
  status: z.enum(["active", "delegated", "retired", "pending"]).optional(),
  display_value: z.string().trim().max(300).optional(),
  owner_name: z.string().max(200).nullable().optional(),
  owner_role: z.string().max(200).nullable().optional(),
  source_url: z.string().max(2048).nullable().optional(),
  verified_at: timestampSchema.nullable().optional(),
  renewal_due_at: timestampSchema.nullable().optional(),
});
export type RegistryUpdateRequest = z.infer<typeof registryUpdateRequestSchema>;

// Seals

export const sealIssueRequestSchema = z.object({
  entity_slug: z.string(),
  sender_id: z.string().min(1).max(20),
  text: z.string().trim().min(1).max(1000),
  channel: z.enum(["sms", "email"]).default("sms"),
  language: z.enum(["en", "ar"]).default("en"),
  recipient: z.string().max(20).optional(),
});
export type SealIssueRequest = z.input<typeof sealIssueRequestSchema>;

export const sealRecordSchema = z.object({
  id: z.string(),
  code: z.string(),
  entity_slug: z.string(),
  channel: z.string(),
  sender_id: z.string(),
  display_text: z.string().nullable(),
  sealed_text: z.string().nullable(),
  issued_at: timestampSchema,
  expires_at: timestampSchema,
  status: z.enum(["active", "expired", "revoked"]),
  verify_count: z.number().int().nonnegative(),
});

export const sealsResponseSchema = z.object({
  seals: z.array(sealRecordSchema),
  fake_attempts: z.array(
    z.object({
      id: z.string(),
      code_input: z.string(),
      result: z.string(),
      created_at: timestampSchema,
    }),
  ),
});

// Public warnings

export const alertRecordSchema = z.object({
  id: z.string(),
  case_id: z.string().nullable(),
  title: bilingualSchema,
  body: bilingualSchema,
  emirate: z.string().nullable(),
  service: z.string().nullable(),
  status: z.enum(["draft", "approved", "published", "retired"]),
  ai_generated: z.boolean(),
  approved_by: z.string().nullable(),
  published_at: timestampSchema.nullable(),
});

export type AlertRecord = z.infer<typeof alertRecordSchema>;

export const alertDraftRequestSchema = z.object({
  case_id: z.string().optional(),
  title: bilingualSchema.optional(),
  body: bilingualSchema.optional(),
});

// GET /api/command/alerts
export const alertRecordsResponseSchema = z.object({
  alerts: z.array(alertRecordSchema),
});

// Data sources

export const dataSourceSchema = z.object({
  id: z.string(),
  name: z.string(),
  portal: z.string(),
  url: z.string(),
  publisher: z.string(),
  coverage: z.string().nullable(),
  last_updated: z.string().nullable(),
  retrieved_at: z.string().nullable(),
  used_for: z.string(),
  license_note: z.string().nullable(),
  // "planned" rows have not been retrieved yet and must be labelled "Planned".
  status: z.enum(["planned", "retrieved"]).default("planned"),
});
export type DataSource = z.infer<typeof dataSourceSchema>;

export const dataSourcesResponseSchema = z.object({
  sources: z.array(dataSourceSchema),
});

// Demo controls

export const demoTriggerRequestSchema = z.object({
  type: z.enum(["new_lookalike", "report_burst", "partner_response"]),
});
export const demoResetRequestSchema = z.object({ token: z.string().min(1) });

export const demoTriggerResponseSchema = z.object({
  type: z.enum(["new_lookalike", "report_burst", "partner_response"]),
  message: z.string(),
  version: z.number().int(),
});

export const demoResetResponseSchema = z.object({
  reset: z.literal(true),
  seeded_at: timestampSchema,
  version: z.number().int(),
});

// GET /api/changes: a cheap counter. Poll it and refetch when the number changes.
export const changesResponseSchema = z.object({
  version: z.number().int(),
  seeded_at: timestampSchema,
});

// GET /api/health
export const healthResponseSchema = z.object({
  web: z.literal("ok"),
  engine: z.enum(["ok", "mock", "unavailable"]),
  demo_mode: z.boolean(),
  store: z.object({
    status: z.literal("ok"),
    // in_memory_demo: the memory store; supabase: Supabase Postgres is the source of truth.
    kind: z.enum(["in_memory_demo", "supabase"]),
    version: z.number().int(),
    seeded_at: timestampSchema,
    cases: z.number().int(),
    signals: z.number().int(),
    hero_case_reports: z.number().int().nullable(),
  }),
  llm: z.enum(["template", "configured"]),
  // What the engine reported on GET /health; null when it is mocked or unreachable.
  engine_info: z
    .object({
      version: z.string(),
      models: z.object({ url: z.string().nullable(), message: z.string().nullable() }),
      replay_mode: z.enum(["auto", "always", "never"]),
      live_lookups: z.boolean(),
    })
    .nullable()
    .default(null),
  // Investigation replay fixtures bundled with the web app, and whether the hero target has one.
  replay: z
    .object({ fixtures: z.number().int(), hero_ready: z.boolean() })
    .default({ fixtures: 0, hero_ready: false }),
  // Cached LLM answers on disk (data/demo/llm-cache). Never the key itself.
  llm_cache_entries: z.number().int().default(0),
});

export type SealRecord = z.infer<typeof sealRecordSchema>;
export type Partner = z.infer<typeof partnerSchema>;
export type CaseEvent = z.infer<typeof caseEventSchema>;
