import "server-only";
// Citizen reports (flow F2): a report becomes a signal with a redacted copy of the content,
// and clustering attaches it to the open case that shares an indicator, or opens a new case.
import type {
  CheckResult,
  FeedbackRequest,
  IndicatorType,
  ReportResponse,
} from "@/lib/contracts";
import type { z } from "zod";
import type { reportRequestSchema } from "@/lib/contracts";
import { sealMessageHash } from "@/lib/seal/canonical";
import { generateSealCode } from "@/lib/seal/code";
import { runCheck } from "./check";
import { caseIdForNumber, caseRefForNumber, indicatorId } from "./seed";
import { extract, formatIban, formatUaePhone } from "./analyzer";
import { getStore, mutate, nextId, type DemoStore } from "./store";
import type { CaseRow, ChannelType, IndicatorRow, SignalRow } from "./types";
import { reportCount } from "./views";

type ReportInput = z.infer<typeof reportRequestSchema>;

// Indicator types that tie reports into one campaign.
const CLUSTER_TYPES: IndicatorType[] = [
  "domain",
  "sms_sender",
  "phone",
  "iban",
  "payment_link",
];

// Removes details that could identify the reporter. Scam links, sender names, and the
// numbers a scam was sent from are kept: they are the evidence.
export function redactReportText(
  text: string,
  keepPhones: string[] = [],
): string {
  const keep = new Set(keepPhones.map((phone) => phone.replace(/\D/g, "")));
  return text
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email removed]")
    .replace(/\b784[-\s]?\d{4}[-\s]?\d{7}[-\s]?\d\b/g, "[ID number removed]")
    .replace(/\b(?:\d[ -]?){13,19}\b/g, (match) => {
      const digits = match.replace(/\D/g, "");
      if (keep.has(digits)) return match;
      return "[card number removed] ";
    })
    .trim();
}

function nextCaseNumber(store: DemoStore): number {
  const numbers = store.cases.map((row) => Number(row.ref.split("-").pop()));
  return Math.max(0, ...numbers.filter((value) => Number.isFinite(value))) + 1;
}

function newTrackingCode(store: DemoStore): string {
  for (;;) {
    const code = `RPT-${generateSealCode().slice(0, 6)}`;
    if (!store.signals.some((row) => row.tracking_code === code)) return code;
  }
}

interface ReportIndicator {
  type: IndicatorType;
  value: string;
  display_value: string;
}

export interface SubmittedReport extends ReportResponse {
  signal_id: string;
  case_id: string | null;
}

// Stores one report and clusters it. The caller has already run the check.
export function storeReport(
  input: ReportInput,
  check: CheckResult,
  extracted: ReportIndicator[],
  now: Date,
): SubmittedReport {
  return mutate((store) => {
    const iso = now.toISOString();
    // Official channels are not fraud indicators, so a report about a genuine message
    // never opens a case against the real service.
    const official = new Set(
      check.indicators
        .filter((item) => item.status === "official")
        .map((item) => `${item.type}:${item.value}`),
    );
    // Email addresses are left out as well: one in a report may be the reporter's own,
    // and the redacted copy removes them for the same reason.
    const usable = extracted.filter(
      (item) =>
        item.type !== "url" &&
        item.type !== "email" &&
        !official.has(`${item.type}:${item.value}`),
    );

    const rows: IndicatorRow[] = usable.map((item) => {
      const id = indicatorId(item.type, item.value);
      let row = store.indicators.find((other) => other.id === id);
      if (!row) {
        row = {
          id,
          type: item.type,
          value: item.value,
          display_value: item.display_value,
          status: check.risk_score >= 0.4 ? "suspicious" : "unknown",
          risk_score: check.risk_score,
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
        store.indicators.push(row);
      } else {
        row.last_seen_at = iso;
      }
      return row;
    });

    // Cluster: the open case that shares the most indicators wins, the oldest on a tie.
    const clusterIds = rows
      .filter((row) => CLUSTER_TYPES.includes(row.type))
      .map((row) => row.id);
    let target: CaseRow | null =
      store.cases
        .filter((caseRow) => caseRow.status !== "closed")
        .map((caseRow) => ({
          caseRow,
          shared: store.caseIndicators.filter(
            (link) =>
              link.case_id === caseRow.id &&
              clusterIds.includes(link.indicator_id),
          ).length,
        }))
        .filter((entry) => entry.shared > 0)
        .sort(
          (a, b) =>
            b.shared - a.shared ||
            a.caseRow.created_at.localeCompare(b.caseRow.created_at),
        )[0]?.caseRow ?? null;

    if (!target && clusterIds.length > 0) {
      const number = nextCaseNumber(store);
      const lead = rows.find((row) => row.id === clusterIds[0]) as IndicatorRow;
      const entitySlug = check.official_alternative?.entity_slug ?? null;
      target = {
        id: caseIdForNumber(number),
        ref: caseRefForNumber(number, now.getUTCFullYear()),
        title: `New report: ${lead.display_value}`,
        summary: "Opened from a citizen report. Waiting for triage.",
        status: "new",
        severity:
          check.risk_score >= 0.7
            ? "high"
            : check.risk_score >= 0.4
              ? "medium"
              : "low",
        risk_score: check.risk_score,
        impersonated_entity_id:
          store.entities.find((row) => row.slug === entitySlug)?.id ?? null,
        owner_name: null,
        first_seen_at: iso,
        first_live_at: null,
        identified_at: null,
        action_started_at: null,
        neutralized_at: null,
        closed_at: null,
        sla_due_at: null,
        seed_report_count: 0,
        is_demo: true,
        created_at: iso,
        updated_at: iso,
      };
      store.cases.push(target);
      store.caseEvents.push({
        id: nextId("evt"),
        case_id: target.id,
        actor_role: "system",
        actor_name: "Burhan",
        event_type: "status_change",
        from_status: null,
        to_status: "new",
        note: `Case opened from a citizen report about ${lead.display_value}.`,
        created_at: iso,
      });
    }

    if (target) {
      const caseId = target.id;
      const isNewCase = target.created_at === iso;
      rows.forEach((row, index) => {
        const linked = store.caseIndicators.some(
          (link) => link.case_id === caseId && link.indicator_id === row.id,
        );
        if (!linked) {
          store.caseIndicators.push({
            case_id: caseId,
            indicator_id: row.id,
            role:
              isNewCase && index === 0 && clusterIds.includes(row.id)
                ? "primary"
                : "related",
          });
        }
      });
      target.updated_at = iso;
    }

    const sender = input.claimed_sender?.trim() || null;
    const channel: ChannelType | null =
      check.input_type === "link"
        ? "website_url"
        : check.input_type === "email"
          ? "email_domain"
          : check.input_type === "social"
            ? "social_account"
            : check.input_type === "app"
              ? "mobile_app"
              : check.input_type === "phone" ||
                  (sender && /^[+\d]/.test(sender))
                ? "phone_number"
                : "sms_sender_id";

    const signal: SignalRow = {
      id: nextId("sig"),
      source: "citizen_report",
      channel_type: channel,
      content_hash: sealMessageHash(input.text),
      content_redacted: redactReportText(
        input.text,
        usable
          .filter((item) => item.type === "phone")
          .map((item) => item.value),
      ),
      language: input.language ?? extract(input.text).language,
      sender_input: sender,
      verdict_at_submit: check.verdict,
      risk_score: check.risk_score,
      anonymous: input.anonymous,
      consent: true,
      // Contact details are not kept by the in-memory demo store.
      contact_provided: !input.anonymous && Boolean(input.contact?.trim()),
      tracking_code: newTrackingCode(store),
      case_id: target?.id ?? null,
      indicator_ids: rows.map((row) => row.id),
      is_demo: true,
      created_at: iso,
    };
    store.signals.push(signal);

    return {
      signal_id: signal.id,
      case_id: target?.id ?? null,
      tracking_code: signal.tracking_code as string,
      case_ref: target?.ref ?? null,
      report_count: target ? reportCount(target) : null,
    };
  });
}

export async function submitReport(
  input: ReportInput,
  options: { now?: Date; useLocalAnalyzer: boolean },
): Promise<SubmittedReport> {
  const now = options.now ?? new Date();
  // Repeat the check without recording it, to learn the verdict and the indicators.
  const check = await runCheck(
    {
      text: input.text,
      input_type: input.input_type,
      claimed_sender: input.claimed_sender,
      language: input.language,
    },
    { now, record: false, useLocalAnalyzer: options.useLocalAnalyzer },
  );
  const store = getStore();
  const extracted: ReportIndicator[] = check.indicators.map((item) => ({
    type: item.type,
    value: item.value,
    display_value:
      store.indicators.find(
        (row) => row.type === item.type && row.value === item.value,
      )?.display_value ??
      (item.type === "phone"
        ? formatUaePhone(item.value)
        : item.type === "iban"
          ? formatIban(item.value)
          : item.value),
  }));
  return storeReport(input, check, extracted, now);
}

// "Was this result right?" Only the fields below are kept, and no contact data.
export function storeFeedback(input: FeedbackRequest, now: Date = new Date()) {
  return mutate((store) => {
    const row = {
      id: nextId("fb"),
      check_id: input.check_id,
      verdict: input.verdict,
      choice: input.choice,
      note: input.note?.trim() ? input.note.trim() : null,
      text: input.text?.trim() ? input.text.trim() : null,
      created_at: now.toISOString(),
    };
    store.feedback.push(row);
    return row;
  });
}
