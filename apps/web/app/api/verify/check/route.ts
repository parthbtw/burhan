import { ok } from "@/lib/api";
import {
  checkRequestSchema,
  checkResultSchema,
  type CheckStreamEvent,
} from "@/lib/contracts";
import { runCheck } from "@/lib/demo/check";
import { DemoError } from "@/lib/demo/errors";
import { enforceRateLimit, handle, readJson } from "@/lib/demo/http";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";

const FRIENDLY =
  "Please paste a message, link, or number to check (up to 5,000 characters).";

// POST /api/verify/check: the citizen check (flow F1).
// With ?stream=1 the answer is newline-delimited JSON: one line per processing step as it
// starts and finishes, then the result. The steps are real, so there are no added delays.
export const POST = handle("verify/check", async (request: Request) => {
  enforceRateLimit(request, "verify-check", 60);
  const input = await readJson(request, checkRequestSchema, FRIENDLY);
  const useLocalAnalyzer = env.engineMock;

  if (new URL(request.url).searchParams.get("stream") !== "1") {
    const result = await runCheck(input, { useLocalAnalyzer });
    return ok(checkResultSchema.parse(result));
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: CheckStreamEvent) =>
        controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      try {
        const result = await runCheck(input, {
          useLocalAnalyzer,
          onStep: async (id, status) => {
            send({ type: "step", id, status });
            // Let this line leave before the next step starts.
            await new Promise<void>((resolve) => setImmediate(resolve));
          },
        });
        send({ type: "result", data: checkResultSchema.parse(result) });
      } catch (error) {
        if (!(error instanceof DemoError)) {
          logger.error("check stream failed", {
            error: error instanceof Error ? error.name : "unknown",
          });
        }
        send({
          type: "error",
          error:
            error instanceof DemoError
              ? { code: error.code, message: error.message }
              : {
                  code: "INTERNAL",
                  message: "Something went wrong. Please try again.",
                },
        });
      }
      controller.close();
    },
  });
  return new Response(stream, {
    headers: {
      "content-type": "application/x-ndjson; charset=utf-8",
      "cache-control": "no-store",
      "x-accel-buffering": "no",
    },
  });
});
