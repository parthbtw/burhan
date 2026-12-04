// Bilingual public warning drafts for a verified case (fast model). A person reviews and
// approves every draft before it is published. Bump the version on any change.
import { z } from "zod";
import type { PromptSpec } from "@/lib/llm";

export const WARNING_PROMPT: PromptSpec = {
  id: "warning",
  version: "warning-2026-11-10-v1",
  instructions: `You draft a short public scam warning for a UAE government entity. It is shown on every phone in Burhan Verify after a communications officer approves it.

You receive JSON facts about a verified scam campaign. Write a title and a body in English and in Arabic.
Rules:
1. Use only the facts given. Never invent a website, phone number, sender ID, amount, date, statistic, or law. Mention a website only if it appears in the facts, and present only official_website as the genuine one.
2. Calm and clear, never alarmist. Say what the fake messages claim, that they are fake and do not come from the entity, what not to do (do not open the link, do not enter card details or codes), and what to do instead (check any message in Burhan, use the official channel).
3. Title: at most 10 words. Body: at most 3 short sentences, under 60 words.
4. Write natural Modern Standard Arabic for "ar" and plain English for "en". Keep domains in Latin letters.
5. Never use the em dash or en dash characters.`,
};

export const warningOutputSchema = z.object({
  title: z.object({
    en: z.string().min(1).max(120),
    ar: z.string().min(1).max(120),
  }),
  body: z.object({
    en: z.string().min(1).max(600),
    ar: z.string().min(1).max(600),
  }),
});
export type WarningOutput = z.infer<typeof warningOutputSchema>;

const bilingual = {
  type: "object",
  properties: { en: { type: "string" }, ar: { type: "string" } },
  required: ["en", "ar"],
  additionalProperties: false,
};

export const WARNING_JSON_SCHEMA: Record<string, unknown> = {
  type: "object",
  properties: { title: bilingual, body: bilingual },
  required: ["title", "body"],
  additionalProperties: false,
};
