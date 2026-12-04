// Row types of the in-memory demo store. They follow the Postgres data model in supabase/migrations.
// Everything in the store is simulated demo data (is_demo is always true).
import type {
  IndicatorType,
  InvestigationEvent,
  InvestigationReport,
  Language,
  Severity,
  Verdict,
} from "@/lib/contracts";
import type { z } from "zod";
import type {
  caseStatusSchema,
  channelTypeSchema,
  demoRoleSchema,
  graphEdgeSchema,
  indicatorStatusSchema,
  inputTypeSchema,
  lookalikeRiskSchema,
  partnerTypeSchema,
  sealResultSchema,
  signalSourceSchema,
  takedownPayloadSchema,
  takedownRequestTypeSchema,
  takedownStatusSchema,
} from "@/lib/contracts";

export type ChannelType = z.infer<typeof channelTypeSchema>;
export type CaseStatus = z.infer<typeof caseStatusSchema>;
export type IndicatorStatus = z.infer<typeof indicatorStatusSchema>;
export type SignalSource = z.infer<typeof signalSourceSchema>;
export type TakedownStatus = z.infer<typeof takedownStatusSchema>;
export type TakedownRequestType = z.infer<typeof takedownRequestTypeSchema>;
export type TakedownPayload = z.infer<typeof takedownPayloadSchema>;
export type PartnerType = z.infer<typeof partnerTypeSchema>;
export type LookalikeRisk = z.infer<typeof lookalikeRiskSchema>;
export type DemoRole = z.infer<typeof demoRoleSchema>;
export type InputType = z.infer<typeof inputTypeSchema>;
export type SealResultCode = z.infer<typeof sealResultSchema>;
export type LinkRelation = z.infer<typeof graphEdgeSchema>["relation"];

export interface EntityRow {
  id: string;
  slug: string;
  name_en: string;
  name_ar: string;
  // Short names are used in sentences such as "Verified by Fujairah Finance Department".
  short_name_en: string;
  short_name_ar: string;
  emirate: string | null;
  entity_type: string;
  website_url: string | null;
  seal_adopted: boolean;
  is_pilot: boolean;
  source_url: string | null;
  verified_at: string | null;
  // Lowercase names a message may use to claim it comes from this entity.
  aliases: string[];
  is_demo: true;
}

export interface ChannelRow {
  id: string;
  entity_id: string;
  channel_type: ChannelType;
  value: string;
  display_value: string;
  label_en: string | null;
  label_ar: string | null;
  platform: string | null;
  status: "active" | "delegated" | "retired" | "pending";
  owner_name: string | null;
  owner_role: string | null;
  source_url: string | null;
  verified_at: string | null;
  is_placeholder: boolean;
  renewal_due_at: string | null;
  is_demo: true;
  created_at: string;
  updated_at: string;
}

export interface PartnerRow {
  id: string;
  name: string;
  partner_type: PartnerType;
  is_simulated: boolean;
  on_burhan: boolean;
  abuse_contact: string;
  request_format: "portal" | "email" | "api" | "form";
  sla_hours: number;
  is_demo: true;
}

export interface DemoUserRow {
  id: string;
  display_name: string;
  title: string;
  initials: string;
  role: DemoRole;
  partner_id: string | null;
  entity_id: string | null;
}

export interface IndicatorRow {
  id: string;
  type: IndicatorType;
  value: string;
  display_value: string;
  status: IndicatorStatus;
  risk_score: number | null;
  first_seen_at: string | null;
  first_live_at: string | null;
  last_seen_at: string | null;
  confirmed_at: string | null;
  confirmed_by: string | null;
  neutralized_at: string | null;
  is_demo: true;
  created_at: string;
  updated_at: string;
}

export interface IndicatorLinkRow {
  id: string;
  source_id: string;
  target_id: string;
  relation: LinkRelation;
  created_at: string;
}

export interface SignalRow {
  id: string;
  source: SignalSource;
  channel_type: ChannelType | null;
  content_hash: string | null;
  content_redacted: string | null;
  language: Language | null;
  sender_input: string | null;
  verdict_at_submit: Verdict | null;
  risk_score: number | null;
  anonymous: boolean;
  consent: boolean;
  // The in-memory demo store never keeps contact details. This only records that one was offered.
  contact_provided: boolean;
  tracking_code: string | null;
  case_id: string | null;
  indicator_ids: string[];
  is_demo: true;
  created_at: string;
}

export interface CaseRow {
  id: string;
  ref: string;
  title: string;
  summary: string | null;
  status: CaseStatus;
  severity: Severity;
  risk_score: number | null;
  impersonated_entity_id: string | null;
  owner_name: string | null;
  first_seen_at: string | null;
  first_live_at: string | null;
  identified_at: string | null;
  action_started_at: string | null;
  neutralized_at: string | null;
  closed_at: string | null;
  sla_due_at: string | null;
  // Closed historical cases carry their report total here instead of 15 sets of signal rows.
  seed_report_count: number;
  is_demo: true;
  created_at: string;
  updated_at: string;
}

export interface CaseIndicatorRow {
  case_id: string;
  indicator_id: string;
  role: "primary" | "related";
}

export interface CaseEventRow {
  id: string;
  case_id: string;
  actor_role: string;
  actor_name: string;
  event_type:
    | "status_change"
    | "comment"
    | "assignment"
    | "investigation"
    | "evidence"
    | "takedown"
    | "alert";
  from_status: CaseStatus | null;
  to_status: CaseStatus | null;
  note: string | null;
  created_at: string;
}

export interface InvestigationRow {
  id: string;
  case_id: string | null;
  target: string;
  mode: "live" | "replay";
  status: "running" | "completed" | "failed";
  report: InvestigationReport | null;
  replay_source: string | null;
  started_at: string;
  completed_at: string | null;
  // Every event sent so far, so a reloaded page can redraw the run.
  events: InvestigationEvent[];
  findings_applied_at: string | null;
}

export interface EvidencePackRow {
  id: string;
  case_id: string;
  version: number;
  content: Record<string, unknown>;
  sha256: string;
  created_by: string;
  created_at: string;
}

export interface CustodyEventRow {
  id: string;
  evidence_pack_id: string;
  action: "created" | "viewed" | "exported" | "sent";
  actor: string;
  sha256: string;
  note: string | null;
  created_at: string;
}

export interface TakedownRow {
  id: string;
  case_id: string;
  partner_id: string;
  // The main indicator. target_ids lists every indicator the request covers.
  indicator_id: string;
  target_ids: string[];
  request_type: TakedownRequestType;
  status: TakedownStatus;
  summary: string;
  payload: TakedownPayload;
  evidence_pack_id: string | null;
  approved_by: string | null;
  sent_at: string | null;
  acknowledged_at: string | null;
  actioned_at: string | null;
  verified_offline_at: string | null;
  reason: string | null;
  is_demo: true;
  created_at: string;
  updated_at: string;
}

export interface TakedownEventRow {
  id: string;
  request_id: string;
  actor_role: string;
  actor_name: string;
  event: string;
  note: string | null;
  created_at: string;
}

export interface LookalikeRow {
  id: string;
  entity_id: string;
  official_domain: string;
  candidate: string;
  fuzzer: string;
  similarity: number;
  registered: boolean;
  registered_at: string | null;
  registrar: string | null;
  has_dns: boolean;
  has_mx: boolean;
  has_website: boolean;
  has_cert: boolean;
  cert_first_seen_at: string | null;
  page_title: string | null;
  risk: LookalikeRisk;
  defensive_flag: boolean;
  status_history: Array<{
    at: string;
    from: LookalikeRisk | null;
    to: LookalikeRisk;
  }>;
  first_detected_at: string;
  last_checked_at: string | null;
  is_demo: true;
}

export interface AlertRow {
  id: string;
  case_id: string | null;
  title_en: string;
  title_ar: string;
  body_en: string;
  body_ar: string;
  emirate: string | null;
  service: string | null;
  status: "draft" | "approved" | "published" | "retired";
  ai_generated: boolean;
  approved_by: string | null;
  published_at: string | null;
  is_demo: true;
  created_at: string;
}

export interface SealRow {
  id: string;
  // Stored without the hyphen, upper case.
  code: string;
  entity_id: string;
  channel: "sms" | "email";
  sender_id: string;
  // Template messages only, with no personal data.
  display_text: string | null;
  sealed_text: string | null;
  message_hash: string;
  recipient_hash: string | null;
  issued_by: string;
  issued_at: string;
  expires_at: string;
  status: "active" | "revoked";
  verify_count: number;
  last_verified_at: string | null;
  is_demo: true;
}

export interface SealVerificationRow {
  id: string;
  seal_id: string | null;
  code_input: string;
  result: SealResultCode;
  // Hash of the canonical text the user supplied. The text itself is never kept.
  text_hash: string | null;
  sender_input: string | null;
  created_at: string;
}

export interface CheckRow {
  id: string;
  created_at: string;
  input_type: InputType;
  verdict: Verdict;
  risk_score: number;
  indicator_hashes: string[];
  language: Language;
  is_demo: true;
}

export interface FeedbackRow {
  id: string;
  check_id: string;
  verdict: Verdict;
  choice: "genuine" | "scam" | "other";
  note: string | null;
  text: string | null;
  created_at: string;
}

export interface DataSourceRow {
  id: string;
  name: string;
  portal: string;
  url: string;
  publisher: string;
  coverage: string | null;
  last_updated: string | null;
  retrieved_at: string | null;
  used_for: string;
  license_note: string | null;
  status: "planned" | "retrieved";
}

export interface KpiBaselineRow {
  metric: "time_to_identify" | "exposure_period";
  value_hours: number;
  label: string;
  source_note: string;
}

export interface AuditRow {
  id: string;
  actor: string;
  action: string;
  object_type: string;
  object_id: string;
  created_at: string;
}

// Everything seed(now) produces. The store adds counters around it.
export interface DemoData {
  seeded_at: string;
  entities: EntityRow[];
  channels: ChannelRow[];
  partners: PartnerRow[];
  demoUsers: DemoUserRow[];
  indicators: IndicatorRow[];
  indicatorLinks: IndicatorLinkRow[];
  signals: SignalRow[];
  cases: CaseRow[];
  caseIndicators: CaseIndicatorRow[];
  caseEvents: CaseEventRow[];
  investigations: InvestigationRow[];
  evidencePacks: EvidencePackRow[];
  custodyEvents: CustodyEventRow[];
  takedowns: TakedownRow[];
  takedownEvents: TakedownEventRow[];
  lookalikes: LookalikeRow[];
  alerts: AlertRow[];
  seals: SealRow[];
  sealVerifications: SealVerificationRow[];
  checks: CheckRow[];
  feedback: FeedbackRow[];
  dataSources: DataSourceRow[];
  kpiBaselines: KpiBaselineRow[];
  auditLog: AuditRow[];
}
