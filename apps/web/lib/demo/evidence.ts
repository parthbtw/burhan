import "server-only";
// Evidence Packs: a canonical JSON document about a case, its
// SHA-256 hash, and a custody trail of every create, view, export, and send.
import type { EvidencePack } from "@/lib/contracts";
import { sha256Hex } from "@/lib/seal/canonical";
import type { Viewer } from "./access";
import { addCaseEvent } from "./cases";
import { notFound } from "./errors";
import { LEGAL_BASIS_LINE } from "./fixtures/scenario";
import { getStore, mutate, nextId, type DemoStore } from "./store";
import { planTakedowns } from "./takedown-plan";
import type { CaseRow, CustodyEventRow, EvidencePackRow } from "./types";
import {
  caseIndicatorRows,
  findCase,
  latestEvidencePack,
  latestInvestigation,
  reportCount,
  toEvidencePack,
} from "./views";

export const SCREENSHOT_WATERMARK = "SIMULATED SCAM EXAMPLE";
export const SCREENSHOT_PATH = "/api/demo/screenshot/fee-refund-portal";

// Canonical JSON: object keys sorted, no extra whitespace. The same content always gives
// the same text, so the same hash.
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record)
    .filter((key) => record[key] !== undefined)
    .sort();
  return `{${keys
    .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`)
    .join(",")}}`;
}

export function hashEvidence(content: unknown): string {
  return sha256Hex(canonicalJson(content));
}

function buildContent(
  caseRow: CaseRow,
  packRef: string,
  now: Date,
): Record<string, unknown> {
  const store = getStore();
  const entity = store.entities.find(
    (row) => row.id === caseRow.impersonated_entity_id,
  );
  const reports = store.signals
    .filter(
      (row) => row.case_id === caseRow.id && row.source === "citizen_report",
    )
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
  const investigation = latestInvestigation(caseRow.id);
  const completed =
    investigation?.status === "completed" && investigation.report
      ? investigation
      : null;
  const verifiedEvent = store.caseEvents
    .filter(
      (event) => event.case_id === caseRow.id && event.to_status === "verified",
    )
    .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
  const tools = new Map<number, string>();
  for (const event of completed?.events ?? []) {
    if (event.event === "step_started") tools.set(event.step_no, event.tool);
  }
  const steps = (completed?.events ?? []).flatMap((event) =>
    event.event === "step_completed"
      ? [
          {
            step_no: event.step_no,
            tool: tools.get(event.step_no) ?? "",
            summary_en: event.summary_en,
            data_ref: event.data_ref,
          },
        ]
      : [],
  );
  const tookScreenshot = steps.some((item) => item.tool === "screenshot");

  return {
    pack_ref: packRef,
    simulated_demo_data: true,
    generated_at: now.toISOString(),
    case: {
      ref: caseRow.ref,
      title: caseRow.title,
      summary: caseRow.summary,
      status: caseRow.status,
      severity: caseRow.severity,
      impersonated_entity: entity
        ? {
            slug: entity.slug,
            name_en: entity.name_en,
            name_ar: entity.name_ar,
          }
        : null,
      first_seen_at: caseRow.first_seen_at,
      first_live_at: caseRow.first_live_at,
      identified_at: caseRow.identified_at,
      neutralized_at: caseRow.neutralized_at,
    },
    reports: {
      count: reportCount(caseRow),
      first_report_at: reports[0]?.created_at ?? null,
      latest_report_at: reports[reports.length - 1]?.created_at ?? null,
      by_language: {
        en: reports.filter((row) => row.language === "en").length,
        ar: reports.filter((row) => row.language === "ar").length,
      },
      // One redacted sample. Reports are anonymous: no reporter details are in the pack.
      sample_redacted: reports[0]?.content_redacted ?? null,
    },
    indicators: caseIndicatorRows(caseRow.id)
      .sort(
        (a, b) =>
          Number(b.role === "primary") - Number(a.role === "primary") ||
          a.indicator.id.localeCompare(b.indicator.id),
      )
      .map(({ indicator, role }) => ({
        type: indicator.type,
        value: indicator.display_value,
        status: indicator.status,
        role,
        first_seen_at: indicator.first_seen_at,
        confirmed_at: indicator.confirmed_at,
        confirmed_by: indicator.confirmed_by,
      })),
    investigation: completed?.report
      ? {
          id: completed.id,
          mode: completed.mode,
          ai_generated: true,
          note: "AI suggestion, reviewed by the analyst. It is not a finding of fact by itself.",
          verdict_suggestion: completed.report.verdict_suggestion,
          confidence: completed.report.confidence,
          summary_en: completed.report.summary_en,
          summary_ar: completed.report.summary_ar,
          key_findings: completed.report.key_findings,
          steps,
        }
      : null,
    screenshots: tookScreenshot
      ? [
          {
            ref: "step:6",
            url: SCREENSHOT_PATH,
            watermark: SCREENSHOT_WATERMARK,
            caption:
              "Simulated example of the fake page. A static image, not a capture of a real site.",
          },
        ]
      : [],
    timeline: store.caseEvents
      .filter((event) => event.case_id === caseRow.id)
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
      .map((event) => ({
        at: event.created_at,
        actor: event.actor_name,
        type: event.event_type,
        text: event.note,
      })),
    verified_by: verifiedEvent
      ? {
          name: verifiedEvent.actor_name,
          role: verifiedEvent.actor_role,
          at: verifiedEvent.created_at,
        }
      : null,
    recipients: planTakedowns(caseRow).map((plan) => ({
      partner: plan.partner.name,
      partner_type: plan.partner.partner_type,
      request: plan.summary,
    })),
    legal_basis: LEGAL_BASIS_LINE,
  };
}

export function addCustody(
  store: DemoStore,
  pack: EvidencePackRow,
  action: CustodyEventRow["action"],
  actor: string,
  note: string | null,
  now: Date,
): void {
  store.custodyEvents.push({
    id: nextId("cust"),
    evidence_pack_id: pack.id,
    action,
    actor,
    sha256: pack.sha256,
    note,
    created_at: now.toISOString(),
  });
}

function actorLabel(viewer: Viewer): string {
  return viewer.display_name;
}

// Call inside mutate().
export function createPackRow(
  store: DemoStore,
  caseRow: CaseRow,
  viewer: Viewer,
  now: Date,
): EvidencePackRow {
  const version = (latestEvidencePack(caseRow.id)?.version ?? 0) + 1;
  const number = caseRow.ref.split("-").pop() ?? caseRow.id;
  const id = `EP-${number}-v${version}`;
  const content = buildContent(caseRow, id, now);
  const pack: EvidencePackRow = {
    id,
    case_id: caseRow.id,
    version,
    content,
    sha256: hashEvidence(content),
    created_by: viewer.display_name,
    created_at: now.toISOString(),
  };
  store.evidencePacks.push(pack);
  addCustody(store, pack, "created", actorLabel(viewer), null, now);
  addCaseEvent(
    store,
    caseRow.id,
    { role: viewer.role, name: viewer.display_name },
    "evidence",
    `Evidence Pack ${id} created. SHA-256 ${pack.sha256.slice(0, 12)}...`,
    now,
  );
  caseRow.updated_at = now.toISOString();
  return pack;
}

export function createEvidencePack(
  idOrRef: string,
  viewer: Viewer,
  now: Date = new Date(),
): EvidencePack {
  const caseRow = findCase(idOrRef);
  const pack = mutate((store) => createPackRow(store, caseRow, viewer, now));
  return toEvidencePack(pack);
}

const VIEW_DEDUPE_MS = 15 * 60_000;

// Reading the pack is itself recorded. Repeated views by the same person within 15 minutes
// (a screen refetching while it stays open) count once.
export function readEvidencePack(
  idOrRef: string,
  viewer: Viewer,
  action: "viewed" | "exported",
  note: string | null = null,
  now: Date = new Date(),
): EvidencePack {
  const caseRow = findCase(idOrRef);
  const pack = latestEvidencePack(caseRow.id);
  if (!pack) throw notFound("An Evidence Pack for this case");
  recordAccess(pack, actorLabel(viewer), action, note, now);
  return toEvidencePack(pack);
}

export function recordAccess(
  pack: EvidencePackRow,
  actor: string,
  action: "viewed" | "exported",
  note: string | null,
  now: Date,
): void {
  const store = getStore();
  const recent = store.custodyEvents.some(
    (event) =>
      event.evidence_pack_id === pack.id &&
      event.action === action &&
      event.actor === actor &&
      now.getTime() - new Date(event.created_at).getTime() < VIEW_DEDUPE_MS,
  );
  if (action === "viewed" && recent) return;
  mutate((draft) => addCustody(draft, pack, action, actor, note, now));
}
