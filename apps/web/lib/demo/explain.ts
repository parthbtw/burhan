import "server-only";
// Plain-language reasons for a check result. The verdict rules already chose the verdict
// and wrote the template reasons; the fast model may only reword them (rule 3.5.8, D-21).
// Any change of codes, order, or facts sends the template text back instead.
import type { Verdict } from "@/lib/contracts";
import { generateStructured, withoutDashes, type LlmSource } from "@/lib/llm";
import {
  EXPLAIN_JSON_SCHEMA,
  EXPLAIN_PROMPT,
  explainOutputSchema,
} from "@/lib/prompts/explain";

export interface ReasonText {
  code: string;
  en: string;
  ar: string;
}

// Domains, case references, codes, and numbers: the facts a rewording must keep.
export function factTokens(text: string): Set<string> {
  const tokens = new Set<string>();
  const lower = text.toLowerCase();
  for (const match of lower.matchAll(
    /\b[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+\b/g,
  ))
    tokens.add(match[0]);
  for (const match of lower.matchAll(/\bbrh-\d{4}-\d{4}\b/g))
    tokens.add(match[0]);
  for (const match of text.matchAll(
    /\b[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}\b/g,
  ))
    tokens.add(match[0].toLowerCase());
  for (const match of lower.matchAll(/\+?\d[\d ]{2,}\d/g))
    tokens.add(match[0].replace(/\s/g, ""));
  return tokens;
}

function keepsFacts(before: string, after: string): boolean {
  const old = factTokens(before);
  const now = factTokens(after);
  for (const token of old) if (!now.has(token)) return false;
  for (const token of now) if (!old.has(token)) return false;
  return true;
}

export function validRewording(
  template: ReasonText[],
  candidate: ReasonText[],
): boolean {
  if (candidate.length !== template.length) return false;
  return template.every((reason, index) => {
    const next = candidate[index];
    return (
      next.code === reason.code &&
      next.en.trim() !== "" &&
      next.ar.trim() !== "" &&
      keepsFacts(reason.en, next.en) &&
      keepsFacts(reason.ar, next.ar)
    );
  });
}

export async function explainReasons(input: {
  verdict: Verdict;
  reasons: ReasonText[];
  entity: string | null;
}): Promise<{ reasons: ReasonText[]; source: LlmSource }> {
  const template = input.reasons;
  const { value, source } = await generateStructured<ReasonText[]>({
    feature: "explain",
    prompt: EXPLAIN_PROMPT,
    tier: "fast",
    input: { verdict: input.verdict, entity: input.entity, reasons: template },
    schemaName: "burhan_reasons",
    jsonSchema: EXPLAIN_JSON_SCHEMA,
    parse: (raw) => {
      // The cache stores the parsed list, while the model answers with { reasons }; accept both,
      // so a cached explanation is reused instead of calling the model on every check.
      const parsed = explainOutputSchema.safeParse(
        Array.isArray(raw) ? { reasons: raw } : raw,
      );
      if (!parsed.success) return null;
      const reasons = parsed.data.reasons.map((reason) => ({
        code: reason.code,
        en: withoutDashes(reason.en.trim()),
        ar: withoutDashes(reason.ar.trim()),
      }));
      return validRewording(template, reasons) ? reasons : null;
    },
    fallback: () => template,
    maxOutputTokens: 900,
    // A check must stay quick; the template is fine if the model is slow.
    timeoutMs: 6000,
  });
  return { reasons: value, source };
}
