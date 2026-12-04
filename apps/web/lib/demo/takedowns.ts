import "server-only";
// Takedown requests (flow F4): draft, approve and send (simulated), and the partner's answer.
// No real request leaves Burhan during the hackathon (rule 3.5.10).
import type {
  PartnerRequestDetail,
  PartnerRespondRequest,
  TakedownRequest,
} from "@/lib/contracts";
import type { Viewer } from "./access";
import { addCaseEvent, applyCaseStatus, audit } from "./cases";
import { addCustody, createPackRow, recordAccess } from "./evidence";
import { invalid, notFound } from "./errors";
import { LEGAL_BASIS_LINE } from "./fixtures/scenario";
import { DEMO_CONTACT, REQUESTING_ENTITY } from "./seed";
import { getStore, mutate, nextId, type DemoStore } from "./store";
import { planTakedowns } from "./takedown-plan";
import type { CaseRow, TakedownPayload, TakedownRow } from "./types";
import {
  findCase,
  latestEvidencePack,
  latestInvestigation,
  reportCount,
  toCaseSummary,
  toEvidencePack,
  toTakedown,
  toTakedownEvent,
} from "./views";

const HOUR = 3_600_000;
// A request the partner can still act on.
const OPEN_FOR_PARTNER = new Set([
  "sent",
  "received",
  "in_progress",
  "need_info",
]);
const HIDDEN_FROM_PARTNER = new Set(["draft", "pending_approval"]);

function whyFake(caseRow: CaseRow): string[] {
  const reasons: string[] = [];
  const reports = reportCount(caseRow);
  if (reports > 0) {
    reasons.push(
      `${reports} citizen ${reports === 1 ? "report links" : "reports link"} to this campaign.`,
    );
  }
  const report = latestInvestigation(caseRow.id)?.report;
  for (const finding of report?.key_findings ?? []) {
    if (reasons.length >= 4) break;
    reasons.push(finding.text_en);
  }
  if (reasons.length < 2) {
    reasons.push("A government analyst verified this case as impersonation.");
  }
  return reasons;
}

function takedownEvent(
  store: DemoStore,
  requestId: string,
  actor: { role: string; name: string },
  event: string,
  note: string | null,
  now: Date,
): void {
  store.takedownEvents.push({
    id: nextId("tde"),
    request_id: requestId,
    actor_role: actor.role,
    actor_name: actor.name,
    event,
    note,
    created_at: now.toISOString(),
  });
}

// Drafts one request per partner from the indicators the case holds now. Safe to repeat:
// existing drafts are refreshed, and requests that were already sent are left alone.
// The latest Evidence Pack is attached, and one is created if the case has none.
export function draftTakedowns(
  idOrRef: string,
  viewer: Viewer,
  now: Date = new Date(),
): TakedownRequest[] {
  const caseRow = findCase(idOrRef);
  const plans = planTakedowns(caseRow);
  if (plans.length === 0) {
    throw invalid(
      "This case has no indicator a partner can act on yet. Run the investigation and accept its findings first.",
    );
  }
  const number = caseRow.ref.split("-").pop() ?? caseRow.id;
  mutate((store) => {
    const pack =
      latestEvidencePack(caseRow.id) ??
      createPackRow(store, caseRow, viewer, now);
    const reasons = whyFake(caseRow);
    let drafted = 0;
    for (const plan of plans) {
      const id = `td-${number}-${plan.partner.partner_type}`;
      const payload: TakedownPayload = {
        requesting_entity: REQUESTING_ENTITY,
        why_fake: reasons,
        evidence_pack_sha256: pack.sha256,
        urgency: caseRow.severity,
        response_deadline: new Date(
          now.getTime() + plan.partner.sla_hours * HOUR,
        ).toISOString(),
        contact: DEMO_CONTACT,
        legal_basis: LEGAL_BASIS_LINE,
      };
      const existing = store.takedowns.find((row) => row.id === id);
      if (existing) {
        if (existing.status !== "draft") continue;
        Object.assign(existing, {
          indicator_id: plan.indicator.id,
          target_ids: plan.targets.map((row) => row.id),
          request_type: plan.request_type,
          summary: plan.summary,
          payload,
          evidence_pack_id: pack.id,
          updated_at: now.toISOString(),
        });
        continue;
      }
      store.takedowns.push({
        id,
        case_id: caseRow.id,
        partner_id: plan.partner.id,
        indicator_id: plan.indicator.id,
        target_ids: plan.targets.map((row) => row.id),
        request_type: plan.request_type,
        status: "draft",
        summary: plan.summary,
        payload,
        evidence_pack_id: pack.id,
        approved_by: null,
        sent_at: null,
        acknowledged_at: null,
        actioned_at: null,
        verified_offline_at: null,
        reason: null,
        is_demo: true,
        created_at: now.toISOString(),
        updated_at: now.toISOString(),
      });
      takedownEvent(
        store,
        id,
        { role: viewer.role, name: viewer.display_name },
        "drafted",
        plan.summary,
        now,
      );
      drafted += 1;
    }
    if (drafted > 0) {
      addCaseEvent(
        store,
        caseRow.id,
        { role: viewer.role, name: viewer.display_name },
        "takedown",
        `${drafted} takedown ${drafted === 1 ? "request" : "requests"} drafted for approval.`,
        now,
      );
    }
    caseRow.updated_at = now.toISOString();
  });
  return listTakedowns({ caseId: caseRow.id });
}

export function listTakedowns(
  filter: { caseId?: string; status?: string } = {},
): TakedownRequest[] {
  return getStore()
    .takedowns.filter(
      (row) =>
        (!filter.caseId || row.case_id === filter.caseId) &&
        (!filter.status || row.status === filter.status),
    )
    .sort(
      (a, b) =>
        (b.sent_at ?? b.created_at).localeCompare(a.sent_at ?? a.created_at) ||
        partnerRank(a) - partnerRank(b) ||
        a.id.localeCompare(b.id),
    )
    .map(toTakedown);
}

// Requests made at the same moment are listed hosting, registrar, telecom, bank.
const PARTNER_ORDER = ["hosting", "registrar", "registry", "telecom", "bank"];
function partnerRank(row: TakedownRow): number {
  const type = getStore().partners.find(
    (item) => item.id === row.partner_id,
  )?.partner_type;
  const rank = PARTNER_ORDER.indexOf(type ?? "");
  return rank < 0 ? PARTNER_ORDER.length : rank;
}

// Approve and send (simulated). Nothing leaves Burhan: the request simply becomes visible
// in the partner view. Sending needs a case a person has verified.
function sendRows(
  caseRow: CaseRow,
  rows: TakedownRow[],
  viewer: Viewer,
  now: Date,
): void {
  if (!caseRow.identified_at) {
    throw invalid("Verify the case before sending takedown requests.");
  }
  if (rows.length === 0) {
    throw invalid(
      "There is no draft request to send. Prepare the takedowns first.",
    );
  }
  const actor = { role: viewer.role, name: viewer.display_name };
  const iso = now.toISOString();
  mutate((store) => {
    for (const row of rows) {
      const partner = store.partners.find((item) => item.id === row.partner_id);
      row.status = "sent";
      row.approved_by = viewer.display_name;
      row.sent_at = iso;
      row.updated_at = iso;
      row.payload = {
        ...row.payload,
        response_deadline: new Date(
          now.getTime() + (partner?.sla_hours ?? 24) * HOUR,
        ).toISOString(),
      };
      takedownEvent(
        store,
        row.id,
        actor,
        "sent",
        "Approved and sent (simulated).",
        now,
      );
    }
    const pack = latestEvidencePack(caseRow.id);
    if (pack) {
      const names = rows
        .map(
          (row) =>
            store.partners.find((item) => item.id === row.partner_id)?.name,
        )
        .filter(Boolean)
        .join(", ");
      addCustody(
        store,
        pack,
        "sent",
        viewer.display_name,
        `Sent to ${names}`,
        now,
      );
    }
    addCaseEvent(
      store,
      caseRow.id,
      actor,
      "takedown",
      `${rows.length} takedown ${rows.length === 1 ? "request" : "requests"} approved and sent (simulated).`,
      now,
    );
    if (caseRow.status === "verified") {
      applyCaseStatus(
        store,
        caseRow,
        "action",
        actor,
        "Takedown requests sent.",
        now,
      );
    }
    audit(
      store,
      viewer.display_name,
      "takedowns_sent",
      "case",
      caseRow.id,
      now,
    );
  });
}

export function sendTakedown(
  id: string,
  viewer: Viewer,
  now: Date = new Date(),
) {
  const store = getStore();
  const row = store.takedowns.find(
    (item) => item.id === decodeURIComponent(id),
  );
  if (!row) throw notFound("The takedown request");
  if (row.status !== "draft" && row.status !== "pending_approval") {
    throw invalid("This request was already sent.");
  }
  const caseRow = findCase(row.case_id);
  sendRows(caseRow, [row], viewer, now);
  return { requests: [toTakedown(row)], case: toCaseSummary(caseRow) };
}

export function sendAllTakedowns(
  idOrRef: string,
  viewer: Viewer,
  now: Date = new Date(),
) {
  const caseRow = findCase(idOrRef);
  const drafts = getStore().takedowns.filter(
    (row) =>
      row.case_id === caseRow.id &&
      (row.status === "draft" || row.status === "pending_approval"),
  );
  sendRows(caseRow, drafts, viewer, now);
  return {
    requests: listTakedowns({ caseId: caseRow.id }),
    case: toCaseSummary(caseRow),
  };
}

// Partner view

function partnerRow(requestId: string, partnerId: string): TakedownRow {
  const row = getStore().takedowns.find(
    (item) => item.id === decodeURIComponent(requestId),
  );
  // A request for another partner looks exactly like one that does not exist.
  if (
    !row ||
    row.partner_id !== partnerId ||
    HIDDEN_FROM_PARTNER.has(row.status)
  ) {
    throw notFound("The request");
  }
  return row;
}

export function listPartnerRequests(
  partnerId: string,
  status?: string,
): TakedownRequest[] {
  return getStore()
    .takedowns.filter(
      (row) =>
        row.partner_id === partnerId &&
        !HIDDEN_FROM_PARTNER.has(row.status) &&
        (!status ||
          (status === "open"
            ? OPEN_FOR_PARTNER.has(row.status)
            : row.status === status)),
    )
    .sort(
      (a, b) =>
        Number(OPEN_FOR_PARTNER.has(b.status)) -
          Number(OPEN_FOR_PARTNER.has(a.status)) ||
        (b.sent_at ?? "").localeCompare(a.sent_at ?? ""),
    )
    .map(toTakedown);
}

function partnerDetail(row: TakedownRow): PartnerRequestDetail {
  const store = getStore();
  const pack = row.evidence_pack_id
    ? store.evidencePacks.find((item) => item.id === row.evidence_pack_id)
    : undefined;
  return {
    request: toTakedown(row),
    evidence_pack: pack ? toEvidencePack(pack) : null,
    events: store.takedownEvents
      .filter((event) => event.request_id === row.id)
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
      .map(toTakedownEvent),
  };
}

export function getPartnerRequest(
  requestId: string,
  partner: { partner_id: string; name: string },
  now: Date = new Date(),
): PartnerRequestDetail {
  const row = partnerRow(requestId, partner.partner_id);
  const pack = row.evidence_pack_id
    ? getStore().evidencePacks.find((item) => item.id === row.evidence_pack_id)
    : undefined;
  if (pack) recordAccess(pack, partner.name, "viewed", null, now);
  return partnerDetail(row);
}

function formatDuration(ms: number): string {
  const totalMinutes = Math.max(0, Math.round(ms / 60_000));
  return `${Math.floor(totalMinutes / 60)} h ${totalMinutes % 60} min`;
}

// Applies a partner's answer. Call with the partner that owns the request.
export function respondToRequest(
  requestId: string,
  partner: { partner_id: string; name: string },
  response: PartnerRespondRequest,
  now: Date = new Date(),
): PartnerRequestDetail {
  const row = partnerRow(requestId, partner.partner_id);
  if (!OPEN_FOR_PARTNER.has(row.status)) {
    throw invalid("This request is already closed.");
  }
  if (response.action === "received" && row.status !== "sent") {
    throw invalid("This request was already acknowledged.");
  }
  const caseRow = findCase(row.case_id);
  const actor = { role: "partner", name: partner.name };
  const iso = now.toISOString();
  const note = response.note?.trim() || null;

  mutate((store) => {
    row.updated_at = iso;
    row.acknowledged_at = row.acknowledged_at ?? iso;
    switch (response.action) {
      case "received":
        row.status = "received";
        takedownEvent(store, row.id, actor, "received", note, now);
        break;
      case "need_info":
        row.status = "need_info";
        row.reason = note;
        takedownEvent(store, row.id, actor, "need_info", note, now);
        addCaseEvent(
          store,
          caseRow.id,
          actor,
          "takedown",
          `${partner.name} needs more information${note ? `: ${note}` : "."}`,
          now,
        );
        break;
      case "cant_act":
        row.status = "cant_act";
        row.reason = note;
        takedownEvent(store, row.id, actor, "cant_act", note, now);
        addCaseEvent(
          store,
          caseRow.id,
          actor,
          "takedown",
          `${partner.name} cannot act: ${note}`,
          now,
        );
        break;
      case "action_taken":
        completeAction(store, row, caseRow, actor, note, now);
        break;
    }
    caseRow.updated_at = iso;
  });
  return partnerDetail(row);
}

function completeAction(
  store: DemoStore,
  row: TakedownRow,
  caseRow: CaseRow,
  actor: { role: string; name: string },
  note: string | null,
  now: Date,
): void {
  const iso = now.toISOString();
  row.actioned_at = iso;
  takedownEvent(store, row.id, actor, "action_taken", note, now);

  // Burhan re-checks the target before it trusts the answer. In the demo this is simulated.
  row.verified_offline_at = iso;
  row.status = "resolved";
  takedownEvent(
    store,
    row.id,
    { role: "system", name: "Burhan" },
    "recheck",
    "Simulated re-check: the target no longer responds.",
    now,
  );

  for (const id of row.target_ids) {
    const indicator = store.indicators.find((item) => item.id === id);
    if (!indicator) continue;
    indicator.status = "neutralized";
    indicator.neutralized_at = indicator.neutralized_at ?? iso;
    indicator.updated_at = iso;
    const lookalike = store.lookalikes.find(
      (item) => item.candidate === indicator.value,
    );
    if (lookalike && lookalike.risk !== "watch") {
      lookalike.status_history.push({
        at: iso,
        from: lookalike.risk,
        to: "watch",
      });
      lookalike.risk = "watch";
      lookalike.has_website = false;
      lookalike.has_mx = false;
      lookalike.last_checked_at = iso;
    }
  }
  addCaseEvent(
    store,
    caseRow.id,
    actor,
    "takedown",
    `${actor.name} took action: ${row.summary}. Burhan confirmed it (simulated re-check).`,
    now,
  );

  // The exposure period ends when every primary indicator of the case is neutralized.
  const primaries = store.caseIndicators
    .filter((link) => link.case_id === caseRow.id && link.role === "primary")
    .map((link) =>
      store.indicators.find((item) => item.id === link.indicator_id),
    );
  const allDown =
    primaries.length > 0 &&
    primaries.every((indicator) => indicator?.status === "neutralized");
  if (allDown && !caseRow.neutralized_at) {
    caseRow.neutralized_at = iso;
    const exposure = caseRow.first_live_at
      ? ` Exposure stopped after ${formatDuration(
          now.getTime() - new Date(caseRow.first_live_at).getTime(),
        )}.`
      : "";
    if (caseRow.status === "action" || caseRow.status === "verified") {
      applyCaseStatus(
        store,
        caseRow,
        "monitoring",
        { role: "system", name: "Burhan" },
        `The fake channel is offline.${exposure} Watching for recurrence.`,
        now,
      );
    }
  }
}
