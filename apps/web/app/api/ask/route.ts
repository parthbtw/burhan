import { askRequestSchema } from "@/lib/contracts";
import { answerAsk, chunkAnswer } from "@/lib/demo/ask";
import { enforceRateLimit, handle, readJson } from "@/lib/demo/http";
import { env } from "@/lib/env";

// POST /api/ask: Ask Burhan. The answer is streamed as plain text.
// With OPENAI_API_KEY set the agent model answers live (source llm), a known demo input
// can come from the cache (source cache), and otherwise the deterministic templates answer
// (source template). Nothing from the conversation is stored or logged.
export const POST = handle("ask", async (request: Request) => {
  enforceRateLimit(request, "ask", 30);
  const input = await readJson(
    request,
    askRequestSchema,
    "Send your question as a list of messages.",
  );
  const answer = await answerAsk(input, { useLocalAnalyzer: env.engineMock });
  const encoder = new TextEncoder();
  const live = answer.stream?.[Symbol.asyncIterator]();
  const pieces = live ? [] : chunkAnswer(answer.text);
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (live) {
        const next = await live.next();
        if (next.done) controller.close();
        else controller.enqueue(encoder.encode(next.value));
        return;
      }
      const piece = pieces.shift();
      if (piece === undefined) controller.close();
      else controller.enqueue(encoder.encode(piece));
    },
    async cancel() {
      await live?.return?.();
    },
  });
  return new Response(stream, {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "no-store",
      "x-accel-buffering": "no",
      "x-burhan-answer-source": answer.source,
      "x-burhan-answer-language": answer.language,
      "x-burhan-answer-refused": String(answer.refused),
    },
  });
});
