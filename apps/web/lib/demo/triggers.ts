import "server-only";
// Demo controls: things the presenter can make happen on stage.
import { invalid } from "./errors";
import { PARTNER_IDS } from "./fixtures/people";
import {
  HERO_CASE_ID,
  HERO_PHONES,
  HERO_REPORT_TEXTS_AR,
  HERO_REPORT_TEXTS_EN,
  HERO_SENDER_ID,
} from "./fixtures/scenario";
import { addNewTodayLookalike } from "./lookalikes";
import { submitReport } from "./reports";
import { getStore } from "./store";
import { respondToRequest } from "./takedowns";

export type TriggerType = "new_lookalike" | "report_burst" | "partner_response";

const BURST_SIZE = 5;

export async function runTrigger(
  type: TriggerType,
  useLocalAnalyzer: boolean,
  now: Date = new Date(),
): Promise<string> {
  if (type === "new_lookalike") {
    const { lookalike, created } = addNewTodayLookalike(now);
    return created
      ? `Look-alike Watch found ${lookalike.candidate} (critical, new today).`
      : `${lookalike.candidate} is already on the watch list.`;
  }

  if (type === "report_burst") {
    const senders = [HERO_SENDER_ID, ...HERO_PHONES];
    let count: number | null = null;
    for (let i = 0; i < BURST_SIZE; i++) {
      const arabic = i % 2 === 1;
      const texts = arabic ? HERO_REPORT_TEXTS_AR : HERO_REPORT_TEXTS_EN;
      const result = await submitReport(
        {
          text: texts[i % texts.length],
          input_type: "sms",
          claimed_sender: senders[i % senders.length],
          consent: true,
          anonymous: true,
          language: arabic ? "ar" : "en",
        },
        // Spread over the last few seconds so the inbox order is stable.
        {
          now: new Date(now.getTime() - (BURST_SIZE - i) * 1000),
          useLocalAnalyzer,
        },
      );
      count = result.report_count;
    }
    return `${BURST_SIZE} new citizen reports arrived. The case now has ${count} reports.`;
  }

  // partner_response: the hosting provider acknowledges and then acts, without switching views.
  const store = getStore();
  const open = store.takedowns
    .filter(
      (row) =>
        ["sent", "received", "in_progress", "need_info"].includes(row.status) &&
        row.case_id === HERO_CASE_ID,
    )
    .sort(
      (a, b) =>
        Number(b.partner_id === PARTNER_IDS.hosting) -
        Number(a.partner_id === PARTNER_IDS.hosting),
    )[0];
  if (!open) {
    throw invalid(
      "No request is waiting for a partner. Send the takedown requests first.",
    );
  }
  const partner = store.partners.find((row) => row.id === open.partner_id);
  const who = { partner_id: open.partner_id, name: partner?.name ?? "Partner" };
  if (open.status === "sent")
    respondToRequest(open.id, who, { action: "received" }, now);
  respondToRequest(open.id, who, { action: "action_taken" }, now);
  return `${who.name} acknowledged the request and took action: ${open.summary}.`;
}
