import type { ReactNode } from "react";
import { Ev } from "@/components/shared/evidence";

const EVIDENCE =
  /(https?:\/\/[^\s]+|\b(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s]*)?|\+971[\d ]{8,13}|\bAE\d{2}(?: ?\d{3,4}){4,6}\b|\b[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}\b|\b(?:\d{1,3}\.){3}\d{1,3}\b|\bBRH-\d{4}-\d{4}\b|\bEP-\d{4}-v\d+\b)/gi;

// Free text from the API (redacted reports, findings, event notes) with the evidence inside it
// set in the evidence face: links, domains, phone numbers, IBANs, codes, IPs, and references.
export function EvidenceText({ text }: { text: string }): ReactNode {
  const parts: ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(EVIDENCE)) {
    const start = match.index ?? 0;
    // A sentence's full stop is not part of the evidence.
    const value = match[0].replace(/[.,;:)]+$/, "");
    if (start > last) parts.push(text.slice(last, start));
    parts.push(<Ev key={start}>{value}</Ev>);
    last = start + value.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}
