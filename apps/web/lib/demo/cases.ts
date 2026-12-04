import "server-only";
// Case workflow: status changes, comments, and accepting investigation findings.
// AI output never changes a case by itself. Every change here is made by a person (rule 3.5.8).
import type { CaseDetail, GraphEdge } from "@/lib/contracts";
import type { Viewer } from "./access";
import { formatIban, formatUaePhone } from "./analyzer";
import { invalid, notFound } from "./errors";
import { indicatorId } from "./seed";
import { getStore, mutate, nextId, type DemoStore } from "./store";
import type {
  CaseEventRow,
  CaseRow,
  CaseStatus,
  IndicatorRow,
  IndicatorStatus,
} from "./types";
import {
  findCase,
  latestInvestigation,
  toCaseDetail,
  toIndicator,
} from "./views";

// The case workflow: new, triage, verified, action, monitoring, closed.
const TRANSITIONS: Record<CaseStatus, CaseStatus[]> = {
  new: ["triage", "verified", "closed"],
  triage: ["verified", "new", "closed"],
  verified: ["action", "monitoring", "triage", "closed"],
  action: ["monitoring", "closed"],
  monitoring: ["closed", "action"],
  closed: ["monitoring"],
};

export function addCaseEvent(
  store: DemoStore,
  caseId: string,
  actor: { role: string; name: string },
  type: CaseEventRow["event_type"],
  note: string | null,
  now: Date,
  from: CaseStatus | null = null,
  to: CaseStatus | null = null,
): void {
  store.caseEvents.push({
    id: nextId("evt"),
    case_id: caseId,
    actor_role: actor.role,
    actor_name: actor.name,
    event_type: type,
    from_status: from,
    to_status: to,
    note,
    created_at: now.toISOString(),
  });
}

export function audit(
  store: DemoStore,
  actor: string,
  action: string,
  objectType: string,
  objectId: string,
  now: Date,
): void {
  store.auditLog.push({
    id: nextId("aud"),
    actor,
    action,
    object_type: objectType,
    object_id: objectId,
    created_at: now.toISOString(),
  });
}

// Applies a status and its side effects. Call inside mutate().
export function applyCaseStatus(
  store: DemoStore,
  caseRow: CaseRow,
  to: CaseStatus,
  actor: { role: string; name: string },
  note: string | null,
  now: Date,
): void {
  const from = caseRow.status;
  const iso = now.toISOString();
  caseRow.status = to;
  caseRow.updated_at = iso;
  if (to === "verified") {
    // Verifying is the human confirmation: it marks the primary indicators as confirmed fake.
    caseRow.identified_at = caseRow.identified_at ?? iso;
    if (!caseRow.owner_name && actor.role === "analyst")
      caseRow.owner_name = actor.name;
    for (const link of store.caseIndicators) {
      if (link.case_id !== caseRow.id || link.role !== "primary") continue;
      const indicator = store.indicators.find(
        (row) => row.id === link.indicator_id,
      );
      if (!indicator || indicator.status === "neutralized") continue;
      indicator.status = "confirmed_fake";
      indicator.confirmed_at = indicator.confirmed_at ?? iso;
      indicator.confirmed_by = indicator.confirmed_by ?? actor.name;
      indicator.updated_at = iso;
    }
  }
  if (to === "action")
    caseRow.action_started_at = caseRow.action_started_at ?? iso;
  if (to === "closed") caseRow.closed_at = iso;
  if (from === "closed" && to !== "closed") caseRow.closed_at = null;
  addCaseEvent(store, caseRow.id, actor, "status_change", note, now, from, to);
}

export function changeCaseStatus(
  idOrRef: string,
  to: CaseStatus,
  note: string | undefined,
  viewer: Viewer,
  now: Date = new Date(),
): CaseDetail {
  const caseRow = findCase(idOrRef);
  if (caseRow.status === to)
    throw invalid(`The case is already in status ${to}.`);
  if (!TRANSITIONS[caseRow.status].includes(to)) {
    throw invalid(`A case cannot move from ${caseRow.status} to ${to}.`);
  }
  mutate((store) => {
    applyCaseStatus(
      store,
      caseRow,
      to,
      { role: viewer.role, name: viewer.display_name },
      note?.trim() || null,
      now,
    );
    audit(
      store,
      viewer.display_name,
      `case_status_${to}`,
      "case",
      caseRow.id,
      now,
    );
  });
  return toCaseDetail(caseRow);
}

export function addCaseComment(
  idOrRef: string,
  note: string,
  viewer: Viewer,
  now: Date = new Date(),
): CaseDetail {
  const caseRow = findCase(idOrRef);
  mutate((store) => {
    addCaseEvent(
      store,
      caseRow.id,
      { role: viewer.role, name: viewer.display_name },
      "comment",
      note,
      now,
    );
    caseRow.updated_at = now.toISOString();
  });
  return toCaseDetail(caseRow);
}

function displayFor(
  type: IndicatorRow["type"],
  value: string,
  label?: string,
): string {
  if (label) return label;
  if (type === "phone") return formatUaePhone(value);
  if (type === "iban") return formatIban(value);
  return value;
}

// The analyst accepts the investigation report. The indicators it found join the case and
// the graph. Sister domains are marked confirmed fake: this click is the human confirmation.
export function acceptFindings(
  idOrRef: string,
  investigationId: string | undefined,
  viewer: Viewer,
  now: Date = new Date(),
) {
  const caseRow = findCase(idOrRef);
  const store = getStore();
  const investigation = investigationId
    ? store.investigations.find(
        (row) => row.id === investigationId && row.case_id === caseRow.id,
      )
    : latestInvestigation(caseRow.id);
  if (!investigation) {
    throw investigationId
      ? notFound("The investigation")
      : invalid("Run an investigation on this case first.");
  }
  if (investigation.status !== "completed" || !investigation.report) {
    throw invalid("The investigation has not finished yet.");
  }
  const report = investigation.report;
  const iso = now.toISOString();

  // Labels and links come from the graph updates the investigation recorded.
  const labels = new Map<string, string>();
  const edges: GraphEdge[] = [];
  for (const event of investigation.events) {
    if (event.event !== "graph_update") continue;
    for (const node of event.nodes) labels.set(node.id, node.label);
    edges.push(...event.edges);
  }

  const added: IndicatorRow[] = [];
  mutate((draft) => {
    for (const found of report.indicators) {
      const id = indicatorId(found.type, found.value);
      const isDomain = found.type === "domain";
      const isProvider =
        found.type === "registrar" || found.type === "hosting_provider";
      const status: IndicatorStatus = isDomain
        ? "confirmed_fake"
        : isProvider
          ? "unknown"
          : "suspicious";
      let row = draft.indicators.find((item) => item.id === id);
      if (!row) {
        row = {
          id,
          type: found.type,
          value: found.value,
          display_value: displayFor(found.type, found.value, labels.get(id)),
          status,
          risk_score: null,
          first_seen_at: iso,
          first_live_at: null,
          last_seen_at: iso,
          confirmed_at: null,
          confirmed_by: null,
          neutralized_at: null,
          is_demo: true,
          created_at: iso,
          updated_at: iso,
        };
        draft.indicators.push(row);
      }
      if (isDomain && row.status !== "neutralized") {
        row.status = "confirmed_fake";
        row.confirmed_at = row.confirmed_at ?? iso;
        row.confirmed_by = row.confirmed_by ?? viewer.display_name;
        row.updated_at = iso;
      }
      const linked = draft.caseIndicators.some(
        (link) => link.case_id === caseRow.id && link.indicator_id === id,
      );
      if (!linked) {
        draft.caseIndicators.push({
          case_id: caseRow.id,
          indicator_id: id,
          role: "related",
        });
        added.push(row);
      }
    }

    const known = new Set(draft.indicators.map((row) => row.id));
    for (const edge of edges) {
      if (!known.has(edge.source) || !known.has(edge.target)) continue;
      const exists = draft.indicatorLinks.some(
        (link) =>
          link.source_id === edge.source &&
          link.target_id === edge.target &&
          link.relation === edge.relation,
      );
      if (exists) continue;
      draft.indicatorLinks.push({
        id: nextId("lnk"),
        source_id: edge.source,
        target_id: edge.target,
        relation: edge.relation,
        created_at: iso,
      });
    }

    if (!investigation.findings_applied_at)
      investigation.findings_applied_at = iso;
    caseRow.updated_at = iso;
    if (added.length > 0) {
      addCaseEvent(
        draft,
        caseRow.id,
        { role: viewer.role, name: viewer.display_name },
        "investigation",
        `Investigation findings accepted: ${added.length} indicators added to the case (${added
          .map((row) => row.display_value)
          .join(", ")}).`,
        now,
      );
    }
    audit(
      draft,
      viewer.display_name,
      "findings_accepted",
      "case",
      caseRow.id,
      now,
    );
  });

  return { case: toCaseDetail(caseRow), added: added.map(toIndicator) };
}
