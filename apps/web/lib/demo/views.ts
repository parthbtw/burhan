import "server-only";
// Turns store rows into the shapes of the API contracts (lib/contracts).
import type {
  AlertRecord,
  CaseDetail,
  CaseSummary,
  EvidencePack,
  FeedbackRecord,
  GraphEdge,
  GraphNode,
  Indicator,
  InvestigationDetail,
  LookalikeDomain,
  Partner,
  PublicAlert,
  RegistryChannel,
  Signal,
  TakedownRequest,
  DataSource,
  DirectoryEntity,
} from "@/lib/contracts";
import type { z } from "zod";
import type {
  directoryEntitySummarySchema,
  takedownEventSchema,
} from "@/lib/contracts";
import { notFound } from "./errors";
import { getStore } from "./store";
import type {
  AlertRow,
  CaseRow,
  ChannelRow,
  DataSourceRow,
  EntityRow,
  EvidencePackRow,
  FeedbackRow,
  IndicatorRow,
  InvestigationRow,
  LookalikeRow,
  PartnerRow,
  SignalRow,
  TakedownEventRow,
  TakedownRow,
} from "./types";

const REPORT_SOURCES = new Set(["citizen_report", "contact_centre"]);

export function findCase(idOrRef: string): CaseRow {
  const key = decodeURIComponent(idOrRef).trim();
  const row = getStore().cases.find(
    (item) => item.id === key || item.ref.toLowerCase() === key.toLowerCase(),
  );
  if (!row) throw notFound("The case");
  return row;
}

export function findIndicator(id: string): IndicatorRow | undefined {
  return getStore().indicators.find((row) => row.id === id);
}

export function reportCount(caseRow: CaseRow): number {
  const live = getStore().signals.filter(
    (row) => row.case_id === caseRow.id && REPORT_SOURCES.has(row.source),
  ).length;
  return caseRow.seed_report_count + live;
}

export function entityName(entity: EntityRow) {
  return { en: entity.name_en, ar: entity.name_ar };
}

export function toIndicator(row: IndicatorRow): Indicator {
  return {
    id: row.id,
    type: row.type,
    value: row.value,
    display_value: row.display_value,
    status: row.status,
    risk_score: row.risk_score,
    first_seen_at: row.first_seen_at,
    neutralized_at: row.neutralized_at,
  };
}

export function toCaseSummary(row: CaseRow): CaseSummary {
  const entity = getStore().entities.find(
    (item) => item.id === row.impersonated_entity_id,
  );
  return {
    id: row.id,
    ref: row.ref,
    title: row.title,
    status: row.status,
    severity: row.severity,
    risk_score: row.risk_score,
    report_count: reportCount(row),
    owner_name: row.owner_name,
    impersonated_entity: entity
      ? { slug: entity.slug, name: entityName(entity) }
      : null,
    first_seen_at: row.first_seen_at,
    first_live_at: row.first_live_at,
    identified_at: row.identified_at,
    neutralized_at: row.neutralized_at,
    sla_due_at: row.sla_due_at,
    updated_at: row.updated_at,
  };
}

export function caseIndicatorRows(caseId: string) {
  const store = getStore();
  return store.caseIndicators
    .filter((link) => link.case_id === caseId)
    .flatMap((link) => {
      const indicator = store.indicators.find(
        (row) => row.id === link.indicator_id,
      );
      return indicator ? [{ indicator, role: link.role }] : [];
    });
}

export function latestInvestigation(
  caseId: string,
): InvestigationRow | undefined {
  return getStore()
    .investigations.filter((row) => row.case_id === caseId)
    .sort((a, b) => b.started_at.localeCompare(a.started_at))[0];
}

export function latestEvidencePack(
  caseId: string,
): EvidencePackRow | undefined {
  return getStore()
    .evidencePacks.filter((row) => row.case_id === caseId)
    .sort((a, b) => b.version - a.version)[0];
}

export function toCaseDetail(row: CaseRow): CaseDetail {
  const store = getStore();
  return {
    ...toCaseSummary(row),
    summary: row.summary,
    indicators: caseIndicatorRows(row.id)
      .sort(
        (a, b) =>
          Number(b.role === "primary") - Number(a.role === "primary") ||
          a.indicator.type.localeCompare(b.indicator.type) ||
          a.indicator.value.localeCompare(b.indicator.value),
      )
      .map(({ indicator, role }) => ({ ...toIndicator(indicator), role })),
    events: store.caseEvents
      .filter((event) => event.case_id === row.id)
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
      .map((event) => ({
        id: event.id,
        actor_role: event.actor_role,
        actor_name: event.actor_name,
        event_type: event.event_type,
        from_status: event.from_status,
        to_status: event.to_status,
        note: event.note,
        created_at: event.created_at,
      })),
    latest_investigation_id: latestInvestigation(row.id)?.id ?? null,
    latest_evidence_pack_id: latestEvidencePack(row.id)?.id ?? null,
  };
}

export function toSignal(row: SignalRow): Signal {
  const store = getStore();
  const caseRow = row.case_id
    ? store.cases.find((item) => item.id === row.case_id)
    : undefined;
  return {
    id: row.id,
    source: row.source,
    channel_type: row.channel_type,
    content_redacted: row.content_redacted,
    language: row.language,
    verdict_at_submit: row.verdict_at_submit,
    risk_score: row.risk_score,
    indicators: row.indicator_ids.flatMap((id) => {
      const indicator = store.indicators.find((item) => item.id === id);
      return indicator
        ? [
            {
              id: indicator.id,
              type: indicator.type,
              display_value: indicator.display_value,
            },
          ]
        : [];
    }),
    case_id: row.case_id,
    case_ref: caseRow?.ref ?? null,
    created_at: row.created_at,
  };
}

export function toPartner(row: PartnerRow): Partner {
  return {
    id: row.id,
    name: row.name,
    partner_type: row.partner_type,
    is_simulated: row.is_simulated,
    on_burhan: row.on_burhan,
    sla_hours: row.sla_hours,
  };
}

function briefIndicator(row: IndicatorRow) {
  return {
    id: row.id,
    type: row.type,
    display_value: row.display_value,
    status: row.status,
  };
}

export function toTakedown(row: TakedownRow): TakedownRequest {
  const store = getStore();
  const partner = store.partners.find((item) => item.id === row.partner_id);
  const caseRow = store.cases.find((item) => item.id === row.case_id);
  const indicator = store.indicators.find(
    (item) => item.id === row.indicator_id,
  );
  if (!partner || !caseRow || !indicator)
    throw notFound("The takedown request");
  return {
    id: row.id,
    case_id: row.case_id,
    case_ref: caseRow.ref,
    partner: toPartner(partner),
    indicator: briefIndicator(indicator),
    request_type: row.request_type,
    status: row.status,
    payload: row.payload,
    evidence_pack_id: row.evidence_pack_id,
    approved_by: row.approved_by,
    sent_at: row.sent_at,
    acknowledged_at: row.acknowledged_at,
    actioned_at: row.actioned_at,
    verified_offline_at: row.verified_offline_at,
    reason: row.reason,
    created_at: row.created_at,
    targets: row.target_ids.flatMap((id) => {
      const target = store.indicators.find((item) => item.id === id);
      return target ? [briefIndicator(target)] : [];
    }),
    summary: row.summary,
  };
}

export function toTakedownEvent(
  row: TakedownEventRow,
): z.infer<typeof takedownEventSchema> {
  return {
    id: row.id,
    actor_role: row.actor_role,
    actor_name: row.actor_name,
    event: row.event,
    note: row.note,
    created_at: row.created_at,
  };
}

export function toEvidencePack(row: EvidencePackRow): EvidencePack {
  return {
    id: row.id,
    case_id: row.case_id,
    version: row.version,
    sha256: row.sha256,
    content: row.content,
    created_by: row.created_by,
    created_at: row.created_at,
    custody: getStore()
      .custodyEvents.filter((event) => event.evidence_pack_id === row.id)
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
      .map((event) => ({
        action: event.action,
        actor: event.actor,
        sha256: event.sha256,
        created_at: event.created_at,
        note: event.note,
      })),
  };
}

export function toInvestigation(row: InvestigationRow): InvestigationDetail {
  return {
    id: row.id,
    case_id: row.case_id,
    target: row.target,
    mode: row.mode,
    status: row.status,
    report: row.report,
    started_at: row.started_at,
    completed_at: row.completed_at,
    events: row.events,
    findings_applied_at: row.findings_applied_at,
  };
}

// Rows written by a live scan carry this id prefix. The id is the one field that survives both
// backends unchanged, so the table needs no extra column to tell live rows from simulated ones.
export const LIVE_LOOKALIKE_ID_PREFIX = "la-live-";

export function isLiveLookalike(row: Pick<LookalikeRow, "id">): boolean {
  return row.id.startsWith(LIVE_LOOKALIKE_ID_PREFIX);
}

export function toLookalike(row: LookalikeRow): LookalikeDomain {
  const entity = getStore().entities.find((item) => item.id === row.entity_id);
  return {
    id: row.id,
    entity_slug: entity?.slug ?? "",
    official_domain: row.official_domain,
    candidate: row.candidate,
    fuzzer: row.fuzzer,
    similarity: row.similarity,
    registered: row.registered,
    registered_at: row.registered_at,
    registrar: row.registrar,
    has_dns: row.has_dns,
    has_mx: row.has_mx,
    has_website: row.has_website,
    has_cert: row.has_cert,
    page_title: row.page_title,
    risk: row.risk,
    defensive_flag: row.defensive_flag,
    status_history: row.status_history,
    last_checked_at: row.last_checked_at,
    first_detected_at: row.first_detected_at,
    live: isLiveLookalike(row),
  };
}

export function toRegistryChannel(row: ChannelRow): RegistryChannel {
  const entity = getStore().entities.find((item) => item.id === row.entity_id);
  return {
    id: row.id,
    entity_slug: entity?.slug ?? "",
    entity_name: entity ? entityName(entity) : { en: "", ar: "" },
    channel_type: row.channel_type,
    value: row.value,
    display_value: row.display_value,
    platform: row.platform,
    status: row.status,
    owner_name: row.owner_name,
    owner_role: row.owner_role,
    source_url: row.source_url,
    verified_at: row.verified_at,
    is_placeholder: row.is_placeholder,
    renewal_due_at: row.renewal_due_at,
  };
}

export function toAlertRecord(row: AlertRow): AlertRecord {
  return {
    id: row.id,
    case_id: row.case_id,
    title: { en: row.title_en, ar: row.title_ar },
    body: { en: row.body_en, ar: row.body_ar },
    emirate: row.emirate,
    service: row.service,
    status: row.status,
    ai_generated: row.ai_generated,
    approved_by: row.approved_by,
    published_at: row.published_at,
  };
}

export function toPublicAlert(row: AlertRow): PublicAlert {
  return {
    id: row.id,
    title: { en: row.title_en, ar: row.title_ar },
    body: { en: row.body_en, ar: row.body_ar },
    emirate: row.emirate,
    service: row.service,
    published_at: row.published_at ?? row.created_at,
  };
}

export function toDataSource(row: DataSourceRow): DataSource {
  return { ...row };
}

export function toFeedback(row: FeedbackRow): FeedbackRecord {
  return { ...row };
}

export function toDirectorySummary(
  row: EntityRow,
): z.infer<typeof directoryEntitySummarySchema> {
  return {
    slug: row.slug,
    name: entityName(row),
    emirate: row.emirate,
    website_url: row.website_url,
    seal_adopted: row.seal_adopted,
  };
}

export function toDirectoryEntity(row: EntityRow): DirectoryEntity {
  return {
    ...toDirectorySummary(row),
    source_url: row.source_url,
    verified_at: row.verified_at,
    channels: getStore()
      .channels.filter(
        (channel) =>
          channel.entity_id === row.id && channel.status === "active",
      )
      .map((channel) => ({
        channel_type: channel.channel_type,
        value: channel.value,
        display_value: channel.display_value,
        platform: channel.platform,
        source_url: channel.source_url,
        verified_at: channel.verified_at,
        is_placeholder: channel.is_placeholder,
      })),
  };
}

// Network graph of a case: its indicators, a node for the citizen reports, and the links.
export function caseGraph(caseRow: CaseRow): {
  nodes: GraphNode[];
  edges: GraphEdge[];
} {
  const store = getStore();
  const members = caseIndicatorRows(caseRow.id);
  const memberIds = new Set(members.map((item) => item.indicator.id));
  const caseSignals = store.signals.filter(
    (row) => row.case_id === caseRow.id && REPORT_SOURCES.has(row.source),
  );
  const mentions = (indicatorId: string) =>
    caseSignals.filter((row) => row.indicator_ids.includes(indicatorId)).length;

  const nodes: GraphNode[] = members.map(({ indicator }) => ({
    id: indicator.id,
    type: indicator.type,
    label: indicator.display_value,
    status: indicator.status,
    report_count: mentions(indicator.id),
    first_seen_at: indicator.first_seen_at,
  }));
  const edges: GraphEdge[] = store.indicatorLinks
    .filter(
      (link) => memberIds.has(link.source_id) && memberIds.has(link.target_id),
    )
    .map((link) => ({
      id: `${link.source_id}|${link.relation}|${link.target_id}`,
      source: link.source_id,
      target: link.target_id,
      relation: link.relation,
    }));

  const total = reportCount(caseRow);
  if (total > 0) {
    const groupId = `report_group:${caseRow.ref}`;
    const firstReport = caseSignals.map((row) => row.created_at).sort()[0];
    nodes.push({
      id: groupId,
      type: "report_group",
      label: `${total} citizen ${total === 1 ? "report" : "reports"}`,
      status: null,
      report_count: total,
      first_seen_at: firstReport ?? caseRow.created_at,
    });
    for (const { indicator, role } of members) {
      const sentFrom =
        indicator.type === "phone" || indicator.type === "sms_sender";
      const linked =
        role === "primary" &&
        (indicator.type === "domain" || indicator.type === "url");
      if (!sentFrom && !linked) continue;
      const relation = sentFrom ? "sent_from" : "links_to";
      edges.push({
        id: `${groupId}|${relation}|${indicator.id}`,
        source: groupId,
        target: indicator.id,
        relation,
      });
    }
  }
  return { nodes, edges };
}
