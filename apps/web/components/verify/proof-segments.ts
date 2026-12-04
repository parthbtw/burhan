import type { Highlight, Severity } from "@/lib/contracts";

// Turns the checked text and the highlight offsets into pieces the proof block can draw.
// Offsets always refer to the original text. They are checked, sorted, and never allowed to overlap.

const SEVERITY_RANK: Record<Severity, number> = { low: 0, medium: 1, high: 2, critical: 3 };
const LINK_CATEGORIES = new Set(["lookalike_domain", "suspicious_link", "shortened_link"]);

// A link or a bare address. A mark inside one stays inside a single left-to-right run.
const LINK_RUN =
  /(?:(?:https?|hxxps?):\/\/)?(?:[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.|\[\.\]))+[A-Za-z]{2,}(?::\d+)?(?:[/?#][^\s]*)?/g;
const TRAILING = /[.,;:!?)\]،؛]+$/;
const NOWRAP_LIMIT = 36;

export interface PlacedHighlight {
  // Index into the highlights array the API returned.
  index: number;
  start: number;
  end: number;
  high: boolean;
  link: boolean;
}

export type ProofPiece =
  | { kind: "text"; text: string }
  | { kind: "mark"; text: string; index: number; high: boolean; evidence: boolean };

export type ProofNode = ProofPiece | { kind: "run"; nowrap: boolean; pieces: ProofPiece[] };

export function isHigh(severity: Severity): boolean {
  return severity === "high" || severity === "critical";
}

// Finds where each highlight really sits. Trusts the offsets when they match the quoted text,
// otherwise looks the quoted text up in the message. A highlight that cannot be placed is dropped
// from the marks (it still appears in the warning signs list).
export function placeHighlights(text: string, highlights: readonly Highlight[]): PlacedHighlight[] {
  const candidates: PlacedHighlight[] = [];
  highlights.forEach((highlight, index) => {
    let { start, end } = highlight;
    const valid =
      Number.isInteger(start) && Number.isInteger(end) && start >= 0 && end > start && end <= text.length;
    if (!valid || (highlight.text && text.slice(start, end) !== highlight.text)) {
      const found = highlight.text ? text.indexOf(highlight.text) : -1;
      if (found === -1) {
        if (!valid) return;
      } else {
        start = found;
        end = found + highlight.text.length;
      }
    }
    candidates.push({
      index,
      start,
      end,
      high: isHigh(highlight.severity),
      link: LINK_CATEGORIES.has(highlight.category),
    });
  });

  // When two overlap, the more serious one wins; ties go to the one that starts first.
  const byImportance = [...candidates].sort((a, b) => {
    const rank =
      SEVERITY_RANK[highlights[b.index].severity] - SEVERITY_RANK[highlights[a.index].severity];
    return rank !== 0 ? rank : a.start - b.start;
  });
  const accepted: PlacedHighlight[] = [];
  for (const candidate of byImportance) {
    const overlaps = accepted.some((other) => candidate.start < other.end && other.start < candidate.end);
    if (!overlaps) accepted.push(candidate);
  }
  return accepted.sort((a, b) => a.start - b.start);
}

function linkRuns(text: string): Array<{ start: number; end: number }> {
  const runs: Array<{ start: number; end: number }> = [];
  const pattern = new RegExp(LINK_RUN.source, "g");
  for (let match = pattern.exec(text); match !== null; match = pattern.exec(text)) {
    let value = match[0];
    const trailing = TRAILING.exec(value);
    if (trailing) value = value.slice(0, value.length - trailing[0].length);
    if (value.length > 0) runs.push({ start: match.index, end: match.index + value.length });
  }
  return runs;
}

function piecesBetween(
  text: string,
  from: number,
  to: number,
  marks: PlacedHighlight[],
  insideRun: boolean,
): ProofPiece[] {
  const pieces: ProofPiece[] = [];
  let cursor = from;
  for (const mark of marks) {
    if (mark.start > cursor) pieces.push({ kind: "text", text: text.slice(cursor, mark.start) });
    pieces.push({
      kind: "mark",
      text: text.slice(mark.start, mark.end),
      index: mark.index,
      high: mark.high,
      evidence: insideRun || mark.link,
    });
    cursor = mark.end;
  }
  if (cursor < to) pieces.push({ kind: "text", text: text.slice(cursor, to) });
  return pieces;
}

export function buildProof(text: string, highlights: readonly Highlight[]): ProofNode[] {
  const placed = placeHighlights(text, highlights);
  // Only links that hold a mark need their own run. Plain links are drawn as evidence by the renderer.
  const runs = linkRuns(text).filter((run) => {
    const touching = placed.filter((mark) => mark.start < run.end && run.start < mark.end);
    if (touching.length === 0) return false;
    // A mark that crosses the edge of the link would split a run in half: draw it as plain marks instead.
    return touching.every((mark) => mark.start >= run.start && mark.end <= run.end);
  });

  const nodes: ProofNode[] = [];
  let cursor = 0;
  for (const run of runs) {
    const before = placed.filter((mark) => mark.start >= cursor && mark.end <= run.start);
    nodes.push(...piecesBetween(text, cursor, run.start, before, false));
    const inside = placed.filter((mark) => mark.start >= run.start && mark.end <= run.end);
    nodes.push({
      kind: "run",
      nowrap: run.end - run.start <= NOWRAP_LIMIT,
      pieces: piecesBetween(text, run.start, run.end, inside, true),
    });
    cursor = run.end;
  }
  const rest = placed.filter((mark) => mark.start >= cursor);
  nodes.push(...piecesBetween(text, cursor, text.length, rest, false));
  return nodes;
}

// Word-level comparison for the seal check: which runs of the pasted message are not in the
// message the code was issued for. Longest common subsequence over words; marks are merged runs.
export function diffAgainstOriginal(pasted: string, original: string): Array<{ text: string; differs: boolean }> {
  const tokens = pasted.split(/(\s+)/).filter((token) => token.length > 0);
  const words = tokens.filter((token) => !/^\s+$/.test(token));
  const norm = (word: string) => word.normalize("NFKC").toLowerCase();
  const a = words.map(norm);
  const b = original
    .split(/\s+/)
    .filter((word) => word.length > 0)
    .map(norm);

  const rows = a.length + 1;
  const cols = b.length + 1;
  const table = new Uint16Array(rows * cols);
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      table[i * cols + j] =
        a[i] === b[j]
          ? table[(i + 1) * cols + j + 1] + 1
          : Math.max(table[(i + 1) * cols + j], table[i * cols + j + 1]);
    }
  }
  const kept = new Array<boolean>(a.length).fill(false);
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      kept[i] = true;
      i += 1;
      j += 1;
    } else if (table[(i + 1) * cols + j] >= table[i * cols + j + 1]) {
      i += 1;
    } else {
      j += 1;
    }
  }

  const out: Array<{ text: string; differs: boolean }> = [];
  let wordIndex = 0;
  let space = "";
  for (const token of tokens) {
    if (/^\s+$/.test(token)) {
      space += token;
      continue;
    }
    const differs = !kept[wordIndex];
    wordIndex += 1;
    const last = out[out.length - 1];
    if (last && last.differs === differs) {
      last.text += space + token;
    } else if (differs) {
      // The space between a matching run and a marked run stays outside the mark.
      if (last) last.text += space;
      else if (space) out.push({ text: space, differs: false });
      out.push({ text: token, differs: true });
    } else {
      out.push({ text: space + token, differs: false });
    }
    space = "";
  }
  if (space) {
    const last = out[out.length - 1];
    if (last && !last.differs) last.text += space;
    else out.push({ text: space, differs: false });
  }
  return out;
}
