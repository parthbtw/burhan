import "server-only";
// Public warnings (flow F7): draft, approve, publish. A person approves before anything
// reaches the public. A new case draft is worded by the fast model when OPENAI_API_KEY is
// set (ai_generated true), otherwise it comes from the template below.
import type { AlertRecord, Bilingual, PublicAlert } from "@/lib/contracts";
import type { Viewer } from "./access";
import { addCaseEvent, audit } from "./cases";
import { invalid, notFound } from "./errors";
import { getStore, mutate, nextId } from "./store";
import type { AlertRow, CaseRow } from "./types";
import { findCase, toAlertRecord, toPublicAlert } from "./views";
import {
  draftWarning,
  type WarningDraft,
  type WarningFacts,
} from "./warning-draft";

const ORDER: Record<AlertRow["status"], number> = {
  draft: 0,
  approved: 1,
  published: 2,
  retired: 3,
};

export function listAlertRecords(): AlertRecord[] {
  return [...getStore().alerts]
    .sort(
      (a, b) =>
        ORDER[a.status] - ORDER[b.status] ||
        (b.published_at ?? b.created_at).localeCompare(
          a.published_at ?? a.created_at,
        ),
    )
    .map(toAlertRecord);
}

export function listPublicAlerts(emirate?: string | null): PublicAlert[] {
  const wanted = emirate?.trim().toLowerCase();
  return getStore()
    .alerts.filter(
      (row) =>
        row.status === "published" &&
        (!wanted || !row.emirate || row.emirate.toLowerCase() === wanted),
    )
    .sort((a, b) => (b.published_at ?? "").localeCompare(a.published_at ?? ""))
    .map(toPublicAlert);
}

// Template wording for a case without a prepared draft.
function templateFor(caseRow: CaseRow): { title: Bilingual; body: Bilingual } {
  const entity = getStore().entities.find(
    (row) => row.id === caseRow.impersonated_entity_id,
  );
  return {
    title: {
      en: `Scam warning: ${caseRow.title}`,
      ar: "تحذير من رسائل احتيالية",
    },
    body: {
      en: `Messages linked to "${caseRow.title}" are fake${entity ? ` and do not come from the ${entity.short_name_en}` : ""}. Do not open the link or enter card details. Check any message in Burhan.`,
      ar: `هناك رسائل احتيالية مزيفة${entity ? ` لا تصدر عن ${entity.short_name_ar}` : ""}. لا تفتح الرابط ولا تدخل بيانات البطاقة. تحقق من أي رسالة في برهان.`,
    },
  };
}

// The facts the model may use for a case warning. Nothing about reporters is included.
function warningFactsFor(caseRow: CaseRow): WarningFacts {
  const store = getStore();
  const entity = store.entities.find(
    (row) => row.id === caseRow.impersonated_entity_id,
  );
  const primary = new Set(
    store.caseIndicators
      .filter((row) => row.case_id === caseRow.id && row.role === "primary")
      .map((row) => row.indicator_id),
  );
  const fake = store.indicators
    .filter(
      (row) =>
        primary.has(row.id) &&
        ["domain", "url", "sms_sender", "payment_link"].includes(row.type),
    )
    .map((row) => row.display_value)
    .slice(0, 5);
  return {
    case_title: caseRow.title,
    case_summary: caseRow.summary,
    severity: caseRow.severity,
    entity_name: entity
      ? { en: entity.short_name_en, ar: entity.short_name_ar }
      : null,
    emirate: entity?.emirate ?? null,
    official_website: entity?.website_url ?? null,
    fake_indicators: fake,
  };
}

// Creates a draft, or edits the existing draft of the same case.
export async function saveAlertDraft(
  input: { case_id?: string; title?: Bilingual; body?: Bilingual },
  viewer: Viewer,
  now: Date = new Date(),
): Promise<AlertRecord> {
  const caseRow = input.case_id ? findCase(input.case_id) : null;
  if (!caseRow && (!input.title || !input.body)) {
    throw invalid(
      "A warning needs a title and a body in English and Arabic, or a case.",
    );
  }
  // A new case draft without full wording gets an AI draft (template fallback). This runs
  // before the store changes, so a slow model never holds a write.
  const hasDraft =
    caseRow !== null &&
    getStore().alerts.some(
      (alert) => alert.case_id === caseRow.id && alert.status === "draft",
    );
  const generated: WarningDraft | null =
    caseRow && !hasDraft && (!input.title || !input.body)
      ? await draftWarning(warningFactsFor(caseRow), () =>
          templateFor(caseRow),
        )
      : null;
  const row = mutate((store) => {
    const existing = caseRow
      ? store.alerts.find(
          (alert) => alert.case_id === caseRow.id && alert.status === "draft",
        )
      : undefined;
    if (existing) {
      if (input.title) {
        existing.title_en = input.title.en;
        existing.title_ar = input.title.ar;
      }
      if (input.body) {
        existing.body_en = input.body.en;
        existing.body_ar = input.body.ar;
      }
      return existing;
    }
    const template =
      generated ?? (caseRow ? templateFor(caseRow) : null);
    const title = input.title ?? (template as { title: Bilingual }).title;
    const body = input.body ?? (template as { body: Bilingual }).body;
    const entity = caseRow
      ? store.entities.find(
          (item) => item.id === caseRow.impersonated_entity_id,
        )
      : undefined;
    const created: AlertRow = {
      id: nextId("alert"),
      case_id: caseRow?.id ?? null,
      title_en: title.en,
      title_ar: title.ar,
      body_en: body.en,
      body_ar: body.ar,
      emirate: entity?.emirate ?? null,
      service: null,
      status: "draft",
      // Labelled "AI generated" in Command whenever any of the wording came from the model.
      ai_generated: generated?.ai_generated ?? false,
      approved_by: null,
      published_at: null,
      is_demo: true,
      created_at: now.toISOString(),
    };
    store.alerts.push(created);
    audit(
      store,
      viewer.display_name,
      "alert_drafted",
      "alert",
      created.id,
      now,
    );
    return created;
  });
  return toAlertRecord(row);
}

function findAlert(id: string): AlertRow {
  const row = getStore().alerts.find(
    (item) => item.id === decodeURIComponent(id),
  );
  if (!row) throw notFound("The warning");
  return row;
}

export function approveAlert(
  id: string,
  viewer: Viewer,
  now: Date = new Date(),
): AlertRecord {
  const row = findAlert(id);
  if (row.status !== "draft")
    throw invalid(`This warning is already ${row.status}.`);
  mutate((store) => {
    row.status = "approved";
    row.approved_by = viewer.display_name;
    audit(store, viewer.display_name, "alert_approved", "alert", row.id, now);
  });
  return toAlertRecord(row);
}

export function publishAlert(
  id: string,
  viewer: Viewer,
  now: Date = new Date(),
): AlertRecord {
  const row = findAlert(id);
  if (row.status === "draft") {
    throw invalid("Approve the warning before publishing it.");
  }
  if (row.status !== "approved") {
    throw invalid(`This warning is already ${row.status}.`);
  }
  mutate((store) => {
    row.status = "published";
    row.published_at = now.toISOString();
    if (row.case_id) {
      addCaseEvent(
        store,
        row.case_id,
        { role: viewer.role, name: viewer.display_name },
        "alert",
        `Public warning published: "${row.title_en}".`,
        now,
      );
    }
    audit(store, viewer.display_name, "alert_published", "alert", row.id, now);
  });
  return toAlertRecord(row);
}
