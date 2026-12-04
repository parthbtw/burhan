import { ok } from "@/lib/api";
import {
  alertDraftRequestSchema,
  alertRecordSchema,
  alertRecordsResponseSchema,
} from "@/lib/contracts";
import {
  ALERT_APPROVERS,
  ALERT_MANAGERS,
  requireRole,
} from "@/lib/demo/access";
import { listAlertRecords, saveAlertDraft } from "@/lib/demo/alerts";
import { handle, readJson } from "@/lib/demo/http";

// GET /api/command/alerts: every public warning, drafts first.
export const GET = handle("command/alerts", (request: Request) => {
  requireRole(request, ALERT_APPROVERS);
  return ok(alertRecordsResponseSchema.parse({ alerts: listAlertRecords() }));
});

// POST /api/command/alerts: create a bilingual draft, or edit the draft of the same case.
// Without a title and body a new case draft is worded by the fast model (ai_generated true),
// or by the template when no OpenAI key is set or the call fails (ai_generated false).
export const POST = handle("command/alerts", async (request: Request) => {
  const viewer = requireRole(request, ALERT_MANAGERS);
  const input = await readJson(request, alertDraftRequestSchema);
  return ok(alertRecordSchema.parse(await saveAlertDraft(input, viewer)));
});
