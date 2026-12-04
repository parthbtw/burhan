import "server-only";
// AI draft of a bilingual public warning (flow F7). The fast model words it from the case
// facts; a person still approves before anything is published. A draft that names a
// website or number not in the facts is thrown away and the template is used instead.
import type { Bilingual } from "@/lib/contracts";
import { generateStructured, withoutDashes } from "@/lib/llm";
import {
  WARNING_JSON_SCHEMA,
  WARNING_PROMPT,
  warningOutputSchema,
} from "@/lib/prompts/warning";

export interface WarningFacts {
  case_title: string;
  case_summary: string | null;
  severity: string;
  entity_name: Bilingual | null;
  emirate: string | null;
  official_website: string | null;
  fake_indicators: string[];
}

export interface WarningDraft {
  title: Bilingual;
  body: Bilingual;
  ai_generated: boolean;
}

function hostOf(value: string): string {
  return value
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, "")
    .split(/[/?#]/)[0]
    .replace(/^www\./, "");
}

// Every domain and long number in the draft must come from the facts.
export function draftUsesOnlyFacts(
  draft: { title: Bilingual; body: Bilingual },
  facts: WarningFacts,
): boolean {
  const allowed = new Set<string>();
  for (const value of [facts.official_website, ...facts.fake_indicators]) {
    if (value) allowed.add(hostOf(value));
  }
  const allowedText = JSON.stringify(facts).toLowerCase();
  const text = [draft.title.en, draft.title.ar, draft.body.en, draft.body.ar]
    .join(" ")
    .toLowerCase();
  for (const match of text.matchAll(
    /\b(?:https?:\/\/)?(?:www\.)?([a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,})\b/g,
  )) {
    if (!allowed.has(match[1])) return false;
  }
  for (const match of text.matchAll(/\+?\d[\d -]{4,}\d/g)) {
    if (!allowedText.includes(match[0].replace(/[\s-]/g, ""))) return false;
  }
  return true;
}

export async function draftWarning(
  facts: WarningFacts,
  template: () => { title: Bilingual; body: Bilingual },
): Promise<WarningDraft> {
  const { value, source } = await generateStructured({
    feature: "warning_draft",
    prompt: WARNING_PROMPT,
    tier: "fast",
    input: facts,
    schemaName: "burhan_public_warning",
    jsonSchema: WARNING_JSON_SCHEMA,
    parse: (raw) => {
      const parsed = warningOutputSchema.safeParse(raw);
      if (!parsed.success) return null;
      const clean = (text: Bilingual): Bilingual => ({
        en: withoutDashes(text.en.trim()),
        ar: withoutDashes(text.ar.trim()),
      });
      const draft = {
        title: clean(parsed.data.title),
        body: clean(parsed.data.body),
      };
      return draftUsesOnlyFacts(draft, facts) ? draft : null;
    },
    fallback: template,
    maxOutputTokens: 800,
  });
  return { ...value, ai_generated: source !== "template" };
}
