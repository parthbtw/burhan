import { ok } from "@/lib/api";
import { reportRequestSchema, reportResponseSchema } from "@/lib/contracts";
import { enforceRateLimit, handle, readJson } from "@/lib/demo/http";
import { submitReport } from "@/lib/demo/reports";
import { env } from "@/lib/env";

// POST /api/verify/report: a citizen report (flow F2). Needs consent, is anonymous by default,
// stores a redacted copy, and is clustered into the case that shares an indicator.
export const POST = handle("verify/report", async (request: Request) => {
  enforceRateLimit(request, "verify-report", 20);
  const input = await readJson(
    request,
    reportRequestSchema,
    "To send a report, include the message and confirm consent.",
  );
  const report = await submitReport(input, {
    useLocalAnalyzer: env.engineMock,
  });
  return ok(
    reportResponseSchema.parse({
      tracking_code: report.tracking_code,
      case_ref: report.case_ref,
      report_count: report.report_count,
    }),
  );
});
