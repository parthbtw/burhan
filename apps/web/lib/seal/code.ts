// Burhan Seal codes. This file has no server-only imports,
// so screens can use formatSealCodeInput for the XXXX-XXXX input field.

// Crockford Base32: digits and capital letters without I, L, O and U.
export const SEAL_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export const SEAL_CODE_LENGTH = 8;

export const SEAL_LABEL_EN = "Burhan code";
export const SEAL_LABEL_AR = "رمز برهان";

// 40 random bits from the platform's secure random source, written as 8 characters.
export function generateSealCode(): string {
  const bytes = new Uint8Array(5);
  globalThis.crypto.getRandomValues(bytes);
  let acc = 0;
  let bits = 0;
  let out = "";
  for (const byte of bytes) {
    acc = (acc << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += SEAL_ALPHABET[(acc >>> (bits - 5)) & 31];
      bits -= 5;
    }
    acc &= (1 << bits) - 1;
  }
  return out;
}

// Shows a stored code as XXXX-XXXX.
export function formatSealCode(code: string): string {
  const clean = code.replace(/[^0-9A-Za-z]/g, "").toUpperCase();
  return clean.length > 4 ? `${clean.slice(0, 4)}-${clean.slice(4, 8)}` : clean;
}

// Turns what a person typed into the stored form: upper case, no hyphen or spaces.
// Crockford reading rules apply: O is read as 0, I and L are read as 1.
// Returns null when the input cannot be a Burhan code (wrong length, or the letter U).
export function normalizeSealCode(input: string): string | null {
  const clean = input
    .normalize("NFKC")
    .replace(/[\s\-_.]/g, "")
    .toUpperCase()
    .replace(/O/g, "0")
    .replace(/[IL]/g, "1");
  if (clean.length !== SEAL_CODE_LENGTH) return null;
  for (const char of clean) {
    if (!SEAL_ALPHABET.includes(char)) return null;
  }
  return clean;
}

// Formats a partly typed code for an input field: keeps valid characters and adds the hyphen.
export function formatSealCodeInput(input: string): string {
  const clean = input
    .toUpperCase()
    .replace(/O/g, "0")
    .replace(/[IL]/g, "1")
    .split("")
    .filter((char) => SEAL_ALPHABET.includes(char))
    .join("")
    .slice(0, SEAL_CODE_LENGTH);
  return clean.length > 4 ? `${clean.slice(0, 4)}-${clean.slice(4)}` : clean;
}

// The label in English or Arabic, then the code, with or without the hyphen, any letter case.
const SEAL_LINE_SOURCE =
  "(burhan\\s+code|رمز\\s+برهان)\\s*[:：]?\\s*([0-9a-z]{4})[\\s-]?([0-9a-z]{4})(?![0-9a-z])";

export interface DetectedSealCode {
  // Stored form when the code is well formed, otherwise the raw characters in upper case.
  code: string;
  wellFormed: boolean;
  label: "en" | "ar";
  // Position of the whole seal line (label and code) in the text that was passed in.
  start: number;
  end: number;
}

export function detectSealCode(text: string): DetectedSealCode | null {
  const match = new RegExp(SEAL_LINE_SOURCE, "i").exec(text);
  if (!match) return null;
  const raw = `${match[2]}${match[3]}`;
  const normalized = normalizeSealCode(raw);
  return {
    code: normalized ?? raw.toUpperCase(),
    wellFormed: normalized !== null,
    label: /burhan/i.test(match[1]) ? "en" : "ar",
    start: match.index,
    end: match.index + match[0].length,
  };
}

export function stripSealLines(text: string): string {
  return text.replace(new RegExp(SEAL_LINE_SOURCE, "gi"), " ");
}

// The line added to an official message.
export function sealLine(code: string, language: "en" | "ar"): string {
  const label = language === "ar" ? SEAL_LABEL_AR : SEAL_LABEL_EN;
  return `${label}: ${formatSealCode(code)}`;
}
