// Text normalization with an offset map.
// Matching runs on the normalized text. Highlights must point at the ORIGINAL text,
// so every normalized character remembers where it came from.

const HIDDEN_CHARACTERS = /[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/;
// Arabic marks dropped for matching: tatweel, harakat, superscript alef.
const ARABIC_MARKS = /[\u0640\u064b-\u065f\u0670]/;

export function isSkippedCharacter(char: string): boolean {
  return HIDDEN_CHARACTERS.test(char) || ARABIC_MARKS.test(char);
}

function foldCharacter(char: string): string {
  const code = char.charCodeAt(0);
  // Arabic-Indic and Extended Arabic-Indic digits become ASCII digits.
  if (code >= 0x0660 && code <= 0x0669) return String(code - 0x0660);
  if (code >= 0x06f0 && code <= 0x06f9) return String(code - 0x06f0);
  // Alef forms are unified, alef maqsura becomes ya.
  if (char === "\u0623" || char === "\u0625" || char === "\u0622") {
    return "\u0627";
  }
  if (char === "\u0649") return "\u064a";
  return char;
}

// Applies the same folding to a plain string. Used for lexicon phrases and aliases.
export function foldForMatching(text: string): string {
  let out = "";
  for (const char of text.normalize("NFKC")) {
    if (isSkippedCharacter(char)) continue;
    out += foldCharacter(char);
  }
  return out.toLowerCase();
}

export interface NormalizedText {
  original: string;
  normalized: string;
  hasHiddenCharacters: boolean;
  // For the normalized character at index i: where its source starts and ends in the original.
  starts: number[];
  ends: number[];
}

export function normalizeWithOffsets(original: string): NormalizedText {
  let normalized = "";
  const starts: number[] = [];
  const ends: number[] = [];
  let hasHiddenCharacters = false;
  let index = 0;
  for (const char of original) {
    const start = index;
    index += char.length;
    if (HIDDEN_CHARACTERS.test(char)) {
      hasHiddenCharacters = true;
      continue;
    }
    if (ARABIC_MARKS.test(char)) continue;
    for (const piece of char.normalize("NFKC")) {
      if (isSkippedCharacter(piece)) continue;
      const folded = foldCharacter(piece).toLowerCase();
      for (let unit = 0; unit < folded.length; unit++) {
        normalized += folded[unit];
        starts.push(start);
        ends.push(index);
      }
    }
  }
  return { original, normalized, hasHiddenCharacters, starts, ends };
}

// Maps a match in the normalized text back to a span of the original text.
// The end also takes in marks that were dropped right after the match (for example a tanween),
// so a highlight never splits a letter from its mark.
export function toOriginalSpan(
  text: NormalizedText,
  start: number,
  end: number,
): { start: number; end: number; text: string } {
  const originalStart = text.starts[start] ?? text.original.length;
  let originalEnd =
    end > 0 ? (text.ends[end - 1] ?? originalStart) : originalStart;
  while (
    originalEnd < text.original.length &&
    ARABIC_MARKS.test(text.original[originalEnd])
  ) {
    originalEnd += 1;
  }
  return {
    start: originalStart,
    end: originalEnd,
    text: text.original.slice(originalStart, originalEnd),
  };
}

const ARABIC_LETTER = /[\u0621-\u064a]/g;
const LATIN_LETTER = /[a-z]/g;

// Arabic when the message has at least as many Arabic letters as Latin ones, links excluded.
export function detectLanguage(normalizedWithoutLinks: string): "en" | "ar" {
  const arabic = normalizedWithoutLinks.match(ARABIC_LETTER)?.length ?? 0;
  const latin = normalizedWithoutLinks.match(LATIN_LETTER)?.length ?? 0;
  return arabic > 0 && arabic >= latin ? "ar" : "en";
}
