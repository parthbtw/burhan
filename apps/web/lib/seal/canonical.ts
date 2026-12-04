// Hashing for Burhan Seals. Server side only: it uses node:crypto.
import { createHash, createHmac } from "node:crypto";
import { stripSealLines } from "./code";

const ARABIC_INDIC_ZERO = 0x0660;
const EXTENDED_ARABIC_INDIC_ZERO = 0x06f0;

export function asciiDigits(text: string): string {
  return text.replace(/[\u0660-\u0669\u06f0-\u06f9]/g, (digit) => {
    const code = digit.charCodeAt(0);
    const zero =
      code >= EXTENDED_ARABIC_INDIC_ZERO
        ? EXTENDED_ARABIC_INDIC_ZERO
        : ARABIC_INDIC_ZERO;
    return String(code - zero);
  });
}

// Canonical text: NFKC, seal line removed, digits as ASCII, Latin letters in lower case,
// whitespace collapsed and trimmed. Two copies of a message that differ only in spacing,
// letter case, or digit style get the same hash.
export function canonicalSealText(text: string): string {
  return asciiDigits(stripSealLines(text.normalize("NFKC")))
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

export function sealMessageHash(text: string): string {
  return sha256Hex(canonicalSealText(text));
}

// UAE numbers in the forms people type (+971, 00971, 05X) become E.164. Other input: null.
export function normalizeRecipient(input: string): string | null {
  const digits = asciiDigits(input).replace(/[\s\-().]/g, "");
  const match = /^(?:\+971|00971|971|0)([2-9]\d{7,8})$/.exec(digits);
  return match ? `+971${match[1]}` : null;
}

// Optional recipient binding. Only this keyed hash is stored, never the number.
export function recipientHash(e164: string, pepper: string): string {
  return createHmac("sha256", pepper).update(e164, "utf8").digest("hex");
}
