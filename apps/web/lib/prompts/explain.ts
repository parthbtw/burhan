// Plain-language reasons for a check result (fast model). The verdict and the facts are
// fixed before this runs; the model only rewords them. Bump the version on any change.
import { z } from "zod";
import type { PromptSpec } from "@/lib/llm";

export const EXPLAIN_PROMPT: PromptSpec = {
  id: "explain",
  version: "explain-2026-11-10-v1",
  instructions: `You rewrite the reasons behind a Burhan scam-check result so anyone can understand them in a few seconds.

You receive JSON with the verdict and a list of reasons, each with a code and draft English and Arabic text.
Rules:
1. Return exactly the same reasons, with the same codes, in the same order. Do not add, drop, or merge reasons.
2. Keep every fact: domains, numbers, entity names, and case references stay exactly as written. Never add a fact, a number, a website, or a law.
3. Never change the verdict or make it sound stronger or weaker. A "not_verified" result is never described as safe.
4. Plain words for the public: say "fake website" and "look-alike address", not "phishing" or "typosquatting". One sentence per reason, at most 25 words.
5. Write natural Modern Standard Arabic for "ar" and plain English for "en". Keep domains and codes in Latin letters.
6. Never use the em dash or en dash characters.`,
};

export const explainOutputSchema = z.object({
  reasons: z
    .array(
      z.object({
        code: z.string(),
        en: z.string().min(1).max(300),
        ar: z.string().min(1).max(300),
      }),
    )
    .min(1)
    .max(5),
});
export type ExplainOutput = z.infer<typeof explainOutputSchema>;

export const EXPLAIN_JSON_SCHEMA: Record<string, unknown> = {
  type: "object",
  properties: {
    reasons: {
      type: "array",
      items: {
        type: "object",
        properties: {
          code: { type: "string" },
          en: { type: "string" },
          ar: { type: "string" },
        },
        required: ["code", "en", "ar"],
        additionalProperties: false,
      },
    },
  },
  required: ["reasons"],
  additionalProperties: false,
};
