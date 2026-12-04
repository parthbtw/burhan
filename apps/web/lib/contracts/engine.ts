// Contract between the web server and the Burhan Engine.
// Field names are snake_case on the wire, identical to the pydantic models.
import { z } from "zod";
import {
  bilingualSchema,
  confidenceSchema,
  indicatorTypeSchema,
  languageSchema,
  lookalikeRiskSchema,
  MAX_TEXT_LENGTH,
  MAX_URL_LENGTH,
  partnerTypeSchema,
  redFlagCategorySchema,
  severitySchema,
  techniqueSchema,
  timestampSchema,
  verdictSchema,
} from "./common";

// Shared pieces

export const redFlagSchema = z.object({
  category: redFlagCategorySchema,
  matched_text: z.string(),
  start: z.number().int().nonnegative(),
  end: z.number().int().nonnegative(),
  severity: severitySchema,
  reason_code: z.string(),
});
export type RedFlag = z.infer<typeof redFlagSchema>;

export const extractedIndicatorSchema = z.object({
  type: indicatorTypeSchema,
  value: z.string(),
  display_value: z.string(),
});

export const nearestOfficialSchema = z.object({
  official_domain: z.string(),
  entity_slug: z.string(),
  distance: z.number().int().nonnegative(),
  skeleton_distance: z.number().int().nonnegative(),
  similarity: z.number().min(0).max(1),
  technique: techniqueSchema,
});

// The web server owns the Registry and sends the slice the engine needs.
export const registryContextSchema = z.object({
  official_domains: z.array(
    z.object({ domain: z.string(), entity_slug: z.string() }),
  ),
  official_senders: z.array(
    z.object({ sender_id: z.string(), entity_slug: z.string() }),
  ),
  seal_adopted_entities: z.array(z.string()),
});

// GET /health

export const engineHealthSchema = z.object({
  status: z.literal("ok"),
  version: z.string(),
  models: z.object({
    url: z.string().nullable(),
    message: z.string().nullable(),
  }),
  demo_mode: z.boolean(),
  replay_mode: z.enum(["auto", "always", "never"]),
  live_lookups: z.boolean(),
});
export type EngineHealth = z.infer<typeof engineHealthSchema>;

// POST /v1/analyze/message

export const analyzeMessageRequestSchema = z.object({
  text: z.string().min(1).max(MAX_TEXT_LENGTH),
  claimed_sender: z.string().max(100).nullable().default(null),
  registry: registryContextSchema.nullable().default(null),
});
export type AnalyzeMessageRequest = z.input<typeof analyzeMessageRequestSchema>;

export const analyzeMessageResponseSchema = z.object({
  language: languageSchema,
  score: z.number().min(0).max(1),
  model_version: z.string(),
  red_flags: z.array(redFlagSchema),
  indicators: z.array(extractedIndicatorSchema),
  nearest_official: nearestOfficialSchema.nullable(),
  seal_code: z.string().nullable(),
});
export type AnalyzeMessageResponse = z.infer<
  typeof analyzeMessageResponseSchema
>;

// POST /v1/analyze/url

export const analyzeUrlRequestSchema = z.object({
  url: z.string().min(1).max(MAX_URL_LENGTH),
  registry: registryContextSchema.nullable().default(null),
});
export type AnalyzeUrlRequest = z.input<typeof analyzeUrlRequestSchema>;

export const analyzeUrlResponseSchema = z.object({
  registrable_domain: z.string(),
  score: z.number().min(0).max(1),
  model_version: z.string(),
  features: z.record(
    z.string(),
    z.union([z.number(), z.string(), z.boolean()]),
  ),
  red_flags: z.array(redFlagSchema),
  indicators: z.array(extractedIndicatorSchema),
  nearest_official: nearestOfficialSchema.nullable(),
});
export type AnalyzeUrlResponse = z.infer<typeof analyzeUrlResponseSchema>;

// POST /v1/score (risk fusion)

export const scoreRequestSchema = z.object({
  s_url: z.number().min(0).max(1).default(0),
  s_msg: z.number().min(0).max(1).default(0),
  red_flags: z.array(
    z.object({ category: redFlagCategorySchema, severity: severitySchema }),
  ),
  lookalike: z.enum(["close_match", "combosquat", "none"]).default("none"),
});
export type ScoreRequest = z.input<typeof scoreRequestSchema>;

export const scoreResponseSchema = z.object({
  risk: z.number().min(0).max(1),
  band: z.enum(["suspicious_high", "suspicious", "not_verified"]),
  // The model never produces confirmed_fake on its own.
  verdict: verdictSchema.extract(["suspicious", "not_verified"]),
  confidence: confidenceSchema,
  components: z.object({
    s_url: z.number(),
    s_msg: z.number(),
    s_flags: z.number(),
    s_lookalike: z.number(),
  }),
});
export type ScoreResponse = z.infer<typeof scoreResponseSchema>;

// POST /v1/explain

export const explainRequestSchema = z.object({
  verdict: verdictSchema,
  facts: z.array(
    z.object({
      code: z.string(),
      params: z.record(z.string(), z.string()).default({}),
    }),
  ),
  entity_name: bilingualSchema.nullable().default(null),
});
export type ExplainRequest = z.input<typeof explainRequestSchema>;

export const explainResponseSchema = z.object({
  summary: bilingualSchema,
  reasons: z
    .array(z.object({ code: z.string(), en: z.string(), ar: z.string() }))
    .max(5),
  source: z.enum(["llm", "cache", "template"]),
});
export type ExplainResponse = z.infer<typeof explainResponseSchema>;

// POST /v1/cluster

export const clusterRequestSchema = z.object({
  signals: z.array(
    z.object({
      id: z.string(),
      indicators: z.array(
        z.object({ type: indicatorTypeSchema, value: z.string() }),
      ),
      text: z.string().nullable().default(null),
      created_at: timestampSchema,
      case_id: z.string().nullable().default(null),
    }),
  ),
});
export type ClusterRequest = z.input<typeof clusterRequestSchema>;

export const clusterResponseSchema = z.object({
  clusters: z.array(
    z.object({
      signal_ids: z.array(z.string()),
      case_id: z.string().nullable(),
      link_reasons: z.array(z.string()),
    }),
  ),
});
export type ClusterResponse = z.infer<typeof clusterResponseSchema>;

// POST /v1/lookalikes/generate

export const lookalikesGenerateRequestSchema = z.object({
  domain: z.string().min(1).max(253),
  limit: z.number().int().positive().max(2000).default(500),
});
export type LookalikesGenerateRequest = z.input<
  typeof lookalikesGenerateRequestSchema
>;

export const lookalikesGenerateResponseSchema = z.object({
  official_domain: z.string(),
  candidates: z.array(
    z.object({
      candidate: z.string(),
      fuzzer: z.string(),
      similarity: z.number().min(0).max(1),
    }),
  ),
});
export type LookalikesGenerateResponse = z.infer<
  typeof lookalikesGenerateResponseSchema
>;

// POST /v1/lookalikes/check

export const lookalikesCheckRequestSchema = z.object({
  candidates: z.array(z.string()).min(1).max(200),
});
export type LookalikesCheckRequest = z.input<
  typeof lookalikesCheckRequestSchema
>;

export const lookalikeCheckResultSchema = z.object({
  candidate: z.string(),
  registered: z.boolean(),
  registered_at: timestampSchema.nullable(),
  registrar: z.string().nullable(),
  has_dns: z.boolean(),
  has_mx: z.boolean(),
  has_website: z.boolean(),
  has_cert: z.boolean(),
  cert_first_seen_at: timestampSchema.nullable(),
  page_title: z.string().nullable(),
  risk: lookalikeRiskSchema,
  simulated: z.boolean(),
});

export const lookalikesCheckResponseSchema = z.object({
  results: z.array(lookalikeCheckResultSchema),
});
export type LookalikesCheckResponse = z.infer<
  typeof lookalikesCheckResponseSchema
>;

// POST /v1/investigate (Server-Sent Events)

export const investigateRequestSchema = z.object({
  target: z.string().min(1).max(MAX_URL_LENGTH),
  case_id: z.string().nullable().default(null),
  mode: z.enum(["auto", "live", "replay"]).default("auto"),
});
export type InvestigateRequest = z.input<typeof investigateRequestSchema>;

export const graphNodeSchema = z.object({
  id: z.string(),
  type: z.union([indicatorTypeSchema, z.enum(["report_group", "campaign"])]),
  label: z.string(),
  status: z.string().nullable().default(null),
  report_count: z.number().int().nonnegative().default(0),
  first_seen_at: timestampSchema.nullable().default(null),
});
export type GraphNode = z.infer<typeof graphNodeSchema>;

export const graphEdgeSchema = z.object({
  id: z.string(),
  source: z.string(),
  target: z.string(),
  relation: z.enum([
    "hosted_on",
    "registered_with",
    "same_registrant",
    "same_template",
    "payment_goes_to",
    "sent_from",
    "links_to",
    "resolves_to",
    "mentions",
    "uses_nameserver",
  ]),
});
export type GraphEdge = z.infer<typeof graphEdgeSchema>;

export const investigationReportSchema = z.object({
  verdict_suggestion: z.enum([
    "likely_impersonation",
    "suspicious",
    "benign",
    "inconclusive",
  ]),
  confidence: z.number().min(0).max(1),
  summary_en: z.string(),
  summary_ar: z.string(),
  key_findings: z.array(
    z.object({
      text_en: z.string(),
      text_ar: z.string(),
      evidence_refs: z.array(z.string()),
    }),
  ),
  indicators: z.array(
    z.object({
      type: indicatorTypeSchema,
      value: z.string(),
      relation: z.string(),
    }),
  ),
  recommended_actions: z.array(
    z.object({
      action: z.string(),
      partner_type: partnerTypeSchema,
      priority: z.enum(["low", "medium", "high"]),
    }),
  ),
});
export type InvestigationReport = z.infer<typeof investigationReportSchema>;

export const investigationEventSchema = z.discriminatedUnion("event", [
  z.object({
    event: z.literal("step_started"),
    step_no: z.number().int().positive(),
    tool: z.string(),
    narration_en: z.string(),
    narration_ar: z.string(),
  }),
  z.object({
    event: z.literal("step_completed"),
    step_no: z.number().int().positive(),
    summary_en: z.string(),
    data_ref: z.string(),
    duration_ms: z.number().int().nonnegative(),
  }),
  z.object({
    event: z.literal("finding"),
    text_en: z.string(),
    text_ar: z.string(),
    severity: severitySchema,
  }),
  z.object({
    event: z.literal("graph_update"),
    nodes: z.array(graphNodeSchema),
    edges: z.array(graphEdgeSchema),
  }),
  z.object({ event: z.literal("report"), report: investigationReportSchema }),
  z.object({
    event: z.literal("error"),
    code: z.string(),
    message: z.string(),
    recoverable: z.boolean(),
  }),
  z.object({
    event: z.literal("done"),
    investigation_id: z.string(),
    mode: z.enum(["live", "replay"]),
  }),
]);
export type InvestigationEvent = z.infer<typeof investigationEventSchema>;
