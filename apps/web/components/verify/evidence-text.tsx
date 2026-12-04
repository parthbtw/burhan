import { Fragment, type ReactNode } from "react";
import { Ev } from "@/components/shared/evidence";

// Sentences from the API can carry evidence (a link, an address, a case reference, a Burhan code).
// Evidence is always mono and left-to-right, also inside Arabic text, so it is wrapped in Ev here.
const EVIDENCE_SOURCE = [
  // Links
  "(?:https?|hxxps?):\\/\\/[^\\s<>\"']+",
  // Bare addresses such as fujairah.ae or fujairah-refund.com/claim
  "(?:[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\\.)+[A-Za-z]{2,}(?:\\/[^\\s<>\"']*)?",
  // Case references and report tracking codes
  "BRH-[A-Z0-9]+(?:-[A-Z0-9]+)+",
  // Burhan codes (Crockford Base32, capitals only)
  "(?<![A-Za-z0-9-])[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}(?![A-Za-z0-9-])",
].join("|");

const TRAILING = /[.,;:!?)\]،؛]+$/;

export interface TextPart {
  text: string;
  evidence: boolean;
}

export function splitEvidence(text: string): TextPart[] {
  const parts: TextPart[] = [];
  const pattern = new RegExp(EVIDENCE_SOURCE, "g");
  let cursor = 0;
  for (let match = pattern.exec(text); match !== null; match = pattern.exec(text)) {
    let value = match[0];
    // Sentence punctuation after an address belongs to the sentence, not to the address.
    const trailing = TRAILING.exec(value);
    if (trailing) value = value.slice(0, value.length - trailing[0].length);
    if (value.length === 0) continue;
    if (match.index > cursor) parts.push({ text: text.slice(cursor, match.index), evidence: false });
    parts.push({ text: value, evidence: true });
    cursor = match.index + value.length;
    pattern.lastIndex = cursor;
  }
  if (cursor < text.length) parts.push({ text: text.slice(cursor), evidence: false });
  return parts;
}

export function looksLikeEvidence(text: string): boolean {
  const parts = splitEvidence(text.trim());
  return parts.length === 1 && parts[0].evidence;
}

export function EvText({ text }: { text: string }): ReactNode {
  return splitEvidence(text).map((part, index) =>
    part.evidence ? <Ev key={index}>{part.text}</Ev> : <Fragment key={index}>{part.text}</Fragment>,
  );
}

// A sender name is evidence, but it can be written in Arabic. Latin values keep the mono,
// left-to-right evidence face; an Arabic name is shown as ordinary text in its own direction.
export function EvName({ value }: { value: string }): ReactNode {
  return /[\u0600-\u06FF]/.test(value) ? <bdi dir="auto">{value}</bdi> : <Ev>{value}</Ev>;
}
