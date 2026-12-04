// DEMO STAND-IN for the Burhan Engine analysis layer. It is deterministic and rule based: no
// trained model runs here. The two scores it returns (s_url, s_msg) are simple heuristics that
// play the part of the calibrated model probabilities. It runs on every check for the Registry,
// look-alike, and Seal signs; with ENGINE_MOCK=false the engine's model scores and phrase
// detectors replace its heuristics (lib/demo/check.ts), and when the engine is down or slow this
// result is used as it is. services/engine/burhan_engine/text is the Python port; the parity
// fixture in services/engine/tests/fixtures/stand_in_parity.json keeps the two in step.
import { domainToUnicode } from "node:url";
import type {
  IndicatorType,
  Language,
  RedFlag,
  RedFlagCategory,
  Severity,
} from "@/lib/contracts";
import { detectSealCode, type DetectedSealCode } from "@/lib/seal/code";
import {
  editDistance,
  KNOWN_TLDS,
  RISKY_TLDS,
  SHORTENER_DOMAINS,
  similarity,
  skeleton,
  splitDomain,
  type DomainParts,
} from "./domains";
import { LEXICON_RULES } from "./lexicons";
import {
  detectLanguage,
  foldForMatching,
  normalizeWithOffsets,
  toOriginalSpan,
  type NormalizedText,
} from "./text-normalize";

export const DEMO_MODEL_VERSIONS = {
  url: "demo-heuristic-url-1",
  message: "demo-heuristic-msg-1",
} as const;

export type RegistryClass = "official" | "listed" | "none";
export type LookalikeKind = "close_match" | "combosquat" | "none";
export type Technique =
  | "typo"
  | "homoglyph"
  | "tld_swap"
  | "combosquat"
  | "subdomain_abuse"
  | "transliteration"
  | "hyphenation";

// The slice of the Official Registry the analyzer needs. "verified" is false for channels
// that are still demo placeholders: they never count as official proof, and they are never
// flagged as suspicious either.
export interface AnalyzerRegistry {
  domains: Array<{ domain: string; entity_slug: string; verified: boolean }>;
  senders: Array<{ sender_id: string; entity_slug: string; verified: boolean }>;
  phones: Array<{ e164: string; entity_slug: string; verified: boolean }>;
  entities: Array<{ slug: string; seal_adopted: boolean; aliases: string[] }>;
}

export interface NearestOfficial {
  official_domain: string;
  entity_slug: string;
  distance: number;
  skeleton_distance: number;
  similarity: number;
  technique: Technique;
}

export interface Span {
  start: number;
  end: number;
  text: string;
}

export interface LinkFinding {
  host: string;
  registrable: string;
  // The link as written, with obfuscation undone. Null for a bare domain.
  url: string | null;
  hostSpan: Span;
  fullSpan: Span;
  isIp: boolean;
  hasUserinfo: boolean;
  hasPort: boolean;
  path: string;
}

export interface PhoneFinding {
  e164: string;
  span: Span;
}

export interface IbanFinding {
  value: string;
  display: string;
  valid: boolean;
  span: Span;
}

export interface Extraction {
  text: NormalizedText;
  language: Language;
  links: LinkFinding[];
  emails: Array<{ value: string; span: Span }>;
  phones: PhoneFinding[];
  ibans: IbanFinding[];
  seal: DetectedSealCode | null;
  // True when the text is nothing but one link, number, or sender name.
  bare: boolean;
}

export interface ExtractedIndicator {
  type: IndicatorType;
  value: string;
  display_value: string;
}

// Extraction

const DOT = "(?:\\.|\\[\\.\\]|\\(dot\\)|\\[dot\\])";
const LABEL_CHAR = "a-z0-9\\u00e0-\\u052f";
const LABEL = `[${LABEL_CHAR}](?:[${LABEL_CHAR}-]{0,61}[${LABEL_CHAR}])?`;
const LINK_SOURCE =
  `(?<![${LABEL_CHAR}@._-])` +
  "(?<scheme>(?:https?|hxxps?)://)?" +
  "(?<userinfo>[a-z0-9._%+-]+@)?" +
  `(?<host>(?:${LABEL}${DOT})+[a-z][a-z0-9-]{1,62})` +
  "(?<port>:\\d{2,5})?" +
  "(?<path>[/?#][^\\s<>\"'\\u0600-\\u06ff]*)?";
const IP_LINK_SOURCE =
  "(?<scheme>(?:https?|hxxps?)://)(?<host>\\d{1,3}(?:\\.\\d{1,3}){3})(?<port>:\\d{2,5})?(?<path>[/?#][^\\s<>\"'\\u0600-\\u06ff]*)?";
const TRAILING_PUNCTUATION = /[.,;:!?)\]}'"»،؛]+$/;

const PHONE_SOURCE =
  "(?<![\\d+])(?:\\+971|00971|0)[\\s-]?(?:5\\d|[234679])(?:[\\s-]?\\d){7}(?!\\d)";
const IBAN_SOURCE = "(?<![a-z0-9])ae\\d{2}(?:\\s?\\d){19}(?![a-z0-9])";

function overlaps(
  a: { start: number; end: number },
  b: { start: number; end: number },
) {
  return a.start < b.end && b.start < a.end;
}

function cleanHost(raw: string): string {
  return raw.replace(/\[\.\]|\(dot\)|\[dot\]/g, ".");
}

// Cuts unknown endings off a host so "fujairah.ae.Next" (a missing space) reads as fujairah.ae.
function trimToKnownTld(host: string): string | null {
  const labels = host.split(".");
  while (labels.length >= 2) {
    const tld = labels[labels.length - 1];
    if (KNOWN_TLDS.has(tld) || tld.startsWith("xn--")) return labels.join(".");
    labels.pop();
  }
  return null;
}

// IBAN check digits: move the first four characters to the end, turn letters into numbers
// (A is 10), and the whole number must leave remainder 1 when divided by 97.
export function isValidIban(iban: string): boolean {
  const compact = iban.replace(/\s/g, "").toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(compact)) return false;
  const rearranged = compact.slice(4) + compact.slice(0, 4);
  let remainder = 0;
  for (const char of rearranged) {
    const value = /\d/.test(char) ? char : String(char.charCodeAt(0) - 55);
    for (const digit of value)
      remainder = (remainder * 10 + Number(digit)) % 97;
  }
  return remainder === 1;
}

export function formatIban(value: string): string {
  return value.replace(/(.{4})/g, "$1 ").trim();
}

export function formatUaePhone(e164: string): string {
  const mobile = /^\+971(5\d)(\d{3})(\d{4})$/.exec(e164);
  if (mobile) return `+971 ${mobile[1]} ${mobile[2]} ${mobile[3]}`;
  const landline = /^\+971(\d)(\d{3})(\d{4})$/.exec(e164);
  if (landline) return `+971 ${landline[1]} ${landline[2]} ${landline[3]}`;
  return e164;
}

export function normalizeUaePhone(input: string): string | null {
  const digits = foldForMatching(input).replace(/[\s\-().]/g, "");
  const match = /^(?:\+971|00971|971|0)((?:5\d|[234679])\d{7})$/.exec(digits);
  return match ? `+971${match[1]}` : null;
}

export function normalizeSenderId(input: string): string {
  return input.normalize("NFKC").trim().replace(/\s+/g, " ").toUpperCase();
}

function findLinks(text: NormalizedText): {
  links: LinkFinding[];
  emails: Span[];
} {
  const links: LinkFinding[] = [];
  const emails: Span[] = [];
  const taken: Array<{ start: number; end: number }> = [];

  const add = (
    match: RegExpExecArray,
    isIp: boolean,
  ): { email: Span } | null => {
    const groups = match.groups ?? {};
    const indices = match.indices?.groups ?? {};
    const hostRange = indices.host;
    if (!hostRange || !groups.host) return null;
    let host = cleanHost(groups.host);
    let hostEnd = hostRange[1];
    let path = groups.path ?? "";
    let fullEnd = match.index + match[0].length;

    if (!isIp) {
      const trimmed = trimToKnownTld(host);
      if (!trimmed) return null;
      if (trimmed !== host) {
        // The host was cut short, so nothing after it belongs to the link.
        const cleanedLength = cleanHost(groups.host).length;
        const removed = cleanedLength - trimmed.length;
        host = trimmed;
        hostEnd -= removed;
        path = "";
        fullEnd = hostEnd;
      }
    }
    const strippedPath = path.replace(TRAILING_PUNCTUATION, "");
    fullEnd -= path.length - strippedPath.length;
    path = strippedPath;

    const fullRange = { start: match.index, end: fullEnd };
    if (taken.some((range) => overlaps(range, fullRange))) return null;

    // "name@host" without a scheme is an email address, not a link.
    if (groups.userinfo && !groups.scheme) {
      taken.push(fullRange);
      return { email: toOriginalSpan(text, match.index, hostEnd) };
    }

    const parts = isIp ? null : splitDomain(host);
    if (!isIp && !parts) return null;
    taken.push(fullRange);
    const hostSpan = toOriginalSpan(text, hostRange[0], hostEnd);
    const fullSpan = toOriginalSpan(text, fullRange.start, fullRange.end);
    const hasLocator = Boolean(groups.scheme) || path.length > 0;
    const scheme = (groups.scheme ?? "https://").replace("hxxp", "http");
    links.push({
      host,
      registrable: parts ? parts.registrable : host,
      url: hasLocator
        ? `${scheme}${host}${groups.port ?? ""}${text.original.slice(hostSpan.end, fullSpan.end).replace(/^:\d+/, "")}`
        : null,
      hostSpan,
      fullSpan,
      isIp,
      hasUserinfo: Boolean(groups.userinfo),
      hasPort: Boolean(groups.port),
      path,
    });
    return null;
  };

  for (const match of text.normalized.matchAll(
    new RegExp(IP_LINK_SOURCE, "gd"),
  )) {
    add(match, true);
  }
  for (const match of text.normalized.matchAll(
    new RegExp(LINK_SOURCE, "gdu"),
  )) {
    const result = add(match, false);
    if (result) emails.push(result.email);
  }
  links.sort((a, b) => a.fullSpan.start - b.fullSpan.start);
  return { links, emails };
}

export function extract(original: string): Extraction {
  const text = normalizeWithOffsets(original);
  const found = findLinks(text);
  const links = found.links;
  const emails = found.emails.map((span) => ({
    value: foldForMatching(span.text),
    span,
  }));
  const linkSpans = links.map((link) => link.fullSpan);

  const ibans: IbanFinding[] = [];
  for (const match of text.normalized.matchAll(new RegExp(IBAN_SOURCE, "g"))) {
    const span = toOriginalSpan(
      text,
      match.index,
      match.index + match[0].length,
    );
    const value = match[0].replace(/\s/g, "").toUpperCase();
    ibans.push({
      value,
      display: formatIban(value),
      valid: isValidIban(value),
      span,
    });
  }

  const phones: PhoneFinding[] = [];
  for (const match of text.normalized.matchAll(new RegExp(PHONE_SOURCE, "g"))) {
    const span = toOriginalSpan(
      text,
      match.index,
      match.index + match[0].length,
    );
    const blocked =
      linkSpans.some((other) => overlaps(other, span)) ||
      ibans.some((iban) => overlaps(iban.span, span));
    const e164 = normalizeUaePhone(match[0]);
    if (blocked || !e164 || phones.some((phone) => phone.e164 === e164))
      continue;
    phones.push({ e164, span });
  }

  // Language is judged on the words, not on the letters inside links.
  let wordsOnly = "";
  let cursor = 0;
  for (const span of linkSpans) {
    wordsOnly += `${original.slice(cursor, span.start)} `;
    cursor = span.end;
  }
  wordsOnly = foldForMatching(wordsOnly + original.slice(cursor));

  const trimmed = original.trim();
  const bare =
    (links.length === 1 &&
      links[0].fullSpan.text.length >= trimmed.length - 1) ||
    (phones.length === 1 && phones[0].span.text.length >= trimmed.length - 1);

  return {
    text,
    language: detectLanguage(wordsOnly),
    links,
    emails,
    phones,
    ibans,
    seal: detectSealCode(original),
    bare,
  };
}

// Registry matching

export interface LinkMatch {
  link: LinkFinding;
  registry: RegistryClass;
  entity_slug: string | null;
  official_domain: string | null;
}

export interface RegistryMatch {
  links: LinkMatch[];
  sender: {
    value: string;
    kind: "sender" | "number";
    registry: RegistryClass;
    entity_slug: string | null;
  } | null;
  phones: Array<{
    phone: PhoneFinding;
    registry: RegistryClass;
    entity_slug: string | null;
  }>;
  // A claim to come from an entity that has adopted the Burhan Seal.
  govClaim: { entity_slug: string; span: Span | null } | null;
}

function classOf(verified: boolean): RegistryClass {
  return verified ? "official" : "listed";
}

function findGovClaim(
  text: NormalizedText,
  registry: AnalyzerRegistry,
  claimedSender: string | null,
  skip: Span[],
): RegistryMatch["govClaim"] {
  let best: { entity_slug: string; span: Span; length: number } | null = null;
  for (const entity of registry.entities) {
    if (!entity.seal_adopted) continue;
    for (const alias of entity.aliases) {
      const folded = foldForMatching(alias);
      if (!folded) continue;
      let from = 0;
      for (;;) {
        const at = text.normalized.indexOf(folded, from);
        if (at < 0) break;
        const span = toOriginalSpan(text, at, at + folded.length);
        from = at + folded.length;
        if (skip.some((other) => overlaps(other, span))) continue;
        if (
          !best ||
          span.start < best.span.start ||
          (span.start === best.span.start && folded.length > best.length)
        ) {
          best = { entity_slug: entity.slug, span, length: folded.length };
        }
        break;
      }
    }
  }
  if (best) return { entity_slug: best.entity_slug, span: best.span };

  if (claimedSender) {
    const folded = foldForMatching(claimedSender);
    const upper = normalizeSenderId(claimedSender);
    for (const entity of registry.entities) {
      if (!entity.seal_adopted) continue;
      const bySender = registry.senders.some(
        (sender) =>
          sender.entity_slug === entity.slug && sender.sender_id === upper,
      );
      const byAlias = entity.aliases.some(
        (alias) => foldForMatching(alias) === folded,
      );
      if (bySender || byAlias) return { entity_slug: entity.slug, span: null };
    }
  }
  return null;
}

export function matchRegistry(
  extraction: Extraction,
  registry: AnalyzerRegistry,
  claimedSender: string | null,
): RegistryMatch {
  const links: LinkMatch[] = extraction.links.map((link) => {
    const hit = registry.domains
      .filter(
        (entry) =>
          link.host === entry.domain || link.host.endsWith(`.${entry.domain}`),
      )
      // A verified entry wins over a placeholder for the same domain.
      .sort((a, b) => Number(b.verified) - Number(a.verified))[0];
    return {
      link,
      registry: hit ? classOf(hit.verified) : "none",
      entity_slug: hit?.entity_slug ?? null,
      official_domain: hit?.domain ?? null,
    };
  });

  let sender: RegistryMatch["sender"] = null;
  const claimed = claimedSender?.trim();
  if (claimed) {
    const asPhone = normalizeUaePhone(claimed);
    if (asPhone) {
      const hit = registry.phones.find((entry) => entry.e164 === asPhone);
      sender = {
        value: asPhone,
        kind: "number",
        registry: hit ? classOf(hit.verified) : "none",
        entity_slug: hit?.entity_slug ?? null,
      };
    } else {
      const upper = normalizeSenderId(claimed);
      const hit = registry.senders.find((entry) => entry.sender_id === upper);
      sender = {
        value: upper,
        kind: "sender",
        registry: hit ? classOf(hit.verified) : "none",
        entity_slug: hit?.entity_slug ?? null,
      };
    }
  }

  const phones = extraction.phones.map((phone) => {
    const hit = registry.phones.find((entry) => entry.e164 === phone.e164);
    return {
      phone,
      registry: hit ? classOf(hit.verified) : ("none" as RegistryClass),
      entity_slug: hit?.entity_slug ?? null,
    };
  });

  return {
    links,
    sender,
    phones,
    govClaim: findGovClaim(
      extraction.text,
      registry,
      claimed ?? null,
      extraction.links.map((link) => link.fullSpan),
    ),
  };
}

// Look-alike detection

const SUSPICIOUS_KEYWORDS = [
  "refund",
  "pay",
  "payment",
  "fees",
  "fine",
  "fines",
  "secure",
  "verify",
  "login",
  "update",
  "portal",
  "eservices",
  "claim",
  "gov",
];

function unicodeLabel(label: string): string {
  if (!label.startsWith("xn--")) return label;
  const decoded = domainToUnicode(`${label}.com`);
  return decoded ? decoded.replace(/\.com$/, "") : label;
}

const MIN_BRAND_LENGTH = 5;

function closeTo(candidate: string, official: string): boolean {
  const limit = official.length >= 6 ? 2 : 1;
  return candidate !== official && editDistance(candidate, official) <= limit;
}

export function findNearestOfficial(
  parts: DomainParts,
  registry: AnalyzerRegistry,
): { nearest: NearestOfficial; kind: LookalikeKind } | null {
  const label = unicodeLabel(parts.label);
  const labelSkeleton = skeleton(label);
  const pieces = label.split("-").filter(Boolean);
  let best: {
    nearest: NearestOfficial;
    kind: LookalikeKind;
    rank: number;
  } | null = null;

  for (const entry of registry.domains) {
    // Only verified official domains can be imitated "officially". Short names such as
    // "tax" are skipped: they would flag ordinary words in unrelated addresses.
    if (!entry.verified) continue;
    const official = splitDomain(entry.domain);
    if (!official || official.label.length < MIN_BRAND_LENGTH) continue;
    const brand = official.label;
    let technique: Technique | null = null;
    let kind: LookalikeKind = "none";
    let rank = 0;

    if (labelSkeleton === skeleton(brand)) {
      technique =
        label === brand
          ? "tld_swap"
          : label.replace(/-/g, "") === brand
            ? "hyphenation"
            : "homoglyph";
      kind = "close_match";
      rank = 4;
    } else if (closeTo(label, brand)) {
      technique = "typo";
      kind = "close_match";
      rank = 3;
    } else if (
      parts.host.includes(`${entry.domain}.`) ||
      parts.subdomain.includes(brand)
    ) {
      technique = "subdomain_abuse";
      kind = "combosquat";
      rank = 2;
    } else if (
      label.includes(brand) ||
      pieces.some((piece) => closeTo(piece, brand))
    ) {
      technique = "combosquat";
      kind = "combosquat";
      rank = 1;
    }
    if (!technique || (best && best.rank >= rank)) continue;

    best = {
      rank,
      kind,
      nearest: {
        official_domain: entry.domain,
        entity_slug: entry.entity_slug,
        distance: editDistance(parts.registrable, official.registrable),
        skeleton_distance: editDistance(
          `${labelSkeleton}.${parts.suffix}`,
          `${skeleton(brand)}.${official.suffix}`,
        ),
        similarity: similarity(parts.registrable, official.registrable),
        technique,
      },
    };
  }
  return best ? { nearest: best.nearest, kind: best.kind } : null;
}

// Heuristic stand-in for the URL risk model.
export function heuristicUrlScore(
  link: LinkFinding,
  lookalike: LookalikeKind,
): number {
  const parts = splitDomain(link.host);
  const label = parts?.label ?? link.host;
  const tld = parts ? (parts.suffix.split(".").pop() ?? "") : "";
  const hostWords = link.host.split(/[.-]/);
  let score = 0.05;
  if (lookalike !== "none") score += 0.25;
  if (
    SUSPICIOUS_KEYWORDS.some(
      (word) =>
        hostWords.includes(word) || (word.length >= 3 && label.endsWith(word)),
    )
  ) {
    score += 0.15;
  }
  if (
    SUSPICIOUS_KEYWORDS.some((word) => link.path.toLowerCase().includes(word))
  ) {
    score += 0.1;
  }
  if (label.includes("-")) score += 0.1;
  if (RISKY_TLDS.has(tld)) score += 0.1;
  if (link.isIp) score += 0.15;
  if (link.host.includes("xn--") || /[^\x00-\x7f]/.test(link.host))
    score += 0.15;
  if (link.hasUserinfo) score += 0.1;
  if (link.hasPort) score += 0.1;
  if (/\d/.test(label)) score += 0.05;
  if (SHORTENER_DOMAINS.has(link.registrable)) score += 0.1;
  return Math.round(Math.min(0.95, score) * 100) / 100;
}

// Red flags and scores

export interface LinkAssessment extends LinkMatch {
  nearest: NearestOfficial | null;
  lookalike: LookalikeKind;
  shortener: boolean;
  s_url: number;
}

// What the caller already knows about a Burhan code in the text.
export type SealState =
  | { kind: "none" }
  | { kind: "valid" }
  | { kind: "failed"; reason_code: string; severity: Severity };

export interface Analysis {
  language: Language;
  s_url: number;
  s_msg: number;
  red_flags: RedFlag[];
  links: LinkAssessment[];
  nearest_official: NearestOfficial | null;
  lookalike: LookalikeKind;
  indicators: ExtractedIndicator[];
  model_versions: { url: string | null; message: string | null };
}

const MESSAGE_WEIGHTS: Partial<Record<RedFlagCategory, number>> = {
  urgency: 0.2,
  threat_penalty: 0.15,
  reward_lure: 0.2,
  payment_request: 0.25,
  credential_request: 0.25,
};

function lexiconFlags(extraction: Extraction): RedFlag[] {
  const blocked: Array<{ start: number; end: number }> = [
    ...extraction.links.map((link) => link.fullSpan),
    ...extraction.emails.map((email) => email.span),
  ];
  if (extraction.seal) blocked.push(extraction.seal);
  const flags: RedFlag[] = [];
  const seen = new Set<string>();
  for (const rule of LEXICON_RULES) {
    const key = `${rule.category}:${rule.reason_code}`;
    if (seen.has(key)) continue;
    for (const match of extraction.text.normalized.matchAll(rule.pattern)) {
      const span = toOriginalSpan(
        extraction.text,
        match.index,
        match.index + match[0].length,
      );
      if (blocked.some((other) => overlaps(other, span))) continue;
      if (flags.some((flag) => overlaps(flag, span))) continue;
      flags.push({
        category: rule.category,
        matched_text: span.text,
        start: span.start,
        end: span.end,
        severity: rule.severity,
        reason_code: rule.reason_code,
      });
      seen.add(key);
      break;
    }
  }
  return flags;
}

export function assessLinks(
  match: RegistryMatch,
  registry: AnalyzerRegistry,
): LinkAssessment[] {
  return match.links.map((entry) => {
    if (entry.registry !== "none") {
      return {
        ...entry,
        nearest: null,
        lookalike: "none",
        shortener: false,
        s_url: 0,
      };
    }
    const parts = entry.link.isIp ? null : splitDomain(entry.link.host);
    const found = parts ? findNearestOfficial(parts, registry) : null;
    const lookalike = found?.kind ?? "none";
    return {
      ...entry,
      entity_slug: found?.nearest.entity_slug ?? null,
      nearest: found?.nearest ?? null,
      lookalike,
      shortener: SHORTENER_DOMAINS.has(entry.link.registrable),
      s_url: heuristicUrlScore(entry.link, lookalike),
    };
  });
}

export function analyze(
  extraction: Extraction,
  match: RegistryMatch,
  registry: AnalyzerRegistry,
  seal: SealState = { kind: "none" },
): Analysis {
  const links = assessLinks(match, registry);
  const flags = lexiconFlags(extraction);

  const flaggedHosts = new Set<string>();
  for (const entry of links) {
    if (entry.registry !== "none" || flaggedHosts.has(entry.link.host))
      continue;
    flaggedHosts.add(entry.link.host);
    const base = {
      matched_text: entry.link.hostSpan.text,
      start: entry.link.hostSpan.start,
      end: entry.link.hostSpan.end,
    };
    if (entry.nearest) {
      flags.push({
        ...base,
        category: "lookalike_domain",
        severity: "critical",
        reason_code: `lookalike_${entry.nearest.technique}`,
      });
    } else if (entry.shortener) {
      flags.push({
        ...base,
        category: "shortened_link",
        severity: "medium",
        reason_code: "shortened_link",
      });
    } else {
      flags.push({
        ...base,
        category: "suspicious_link",
        severity: "high",
        reason_code: "link_not_in_registry",
      });
    }
  }

  if (extraction.text.hasHiddenCharacters) {
    const at = extraction.text.original.search(
      /[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/,
    );
    flags.push({
      category: "hidden_characters",
      matched_text: "",
      start: Math.max(0, at),
      end: Math.max(0, at),
      severity: "medium",
      reason_code: "hidden_characters",
    });
  }

  if (seal.kind === "failed" && extraction.seal) {
    flags.push({
      category: "seal_mismatch",
      matched_text: extraction.text.original.slice(
        extraction.seal.start,
        extraction.seal.end,
      ),
      start: extraction.seal.start,
      end: extraction.seal.end,
      severity: seal.severity,
      reason_code: seal.reason_code,
    });
  }
  if (match.govClaim && !extraction.seal) {
    const span = match.govClaim.span;
    flags.push({
      category: "seal_missing",
      matched_text: span?.text ?? "",
      start: span?.start ?? 0,
      end: span?.end ?? 0,
      severity: "medium",
      reason_code: "seal_missing_adopted_entity",
    });
  }
  flags.sort((a, b) => a.start - b.start || a.end - b.end);

  const risky = links.filter((entry) => entry.registry === "none");
  const s_url = risky.reduce((max, entry) => Math.max(max, entry.s_url), 0);
  const best = risky
    .filter((entry) => entry.nearest)
    .sort(
      (a, b) =>
        Number(b.lookalike === "close_match") -
        Number(a.lookalike === "close_match"),
    )[0];
  const lookalike: LookalikeKind = best?.lookalike ?? "none";

  // Heuristic stand-in for the message classifier (Model B). A bare link or number is not
  // a message, so the message score does not apply.
  let s_msg = 0;
  if (!extraction.bare) {
    s_msg = 0.03;
    const categories = new Set(flags.map((flag) => flag.category));
    for (const category of categories) s_msg += MESSAGE_WEIGHTS[category] ?? 0;
    if (match.govClaim && risky.length > 0) s_msg += 0.1;
    s_msg = Math.round(Math.min(0.95, s_msg) * 100) / 100;
  }

  return {
    language: extraction.language,
    s_url,
    s_msg,
    red_flags: flags,
    links,
    nearest_official: best?.nearest ?? null,
    lookalike,
    indicators: listIndicators(extraction, match),
    model_versions: {
      url: risky.length > 0 ? DEMO_MODEL_VERSIONS.url : null,
      message: extraction.bare ? null : DEMO_MODEL_VERSIONS.message,
    },
  };
}

// Indicators in the order they appear, without duplicates.
export function listIndicators(
  extraction: Extraction,
  match: RegistryMatch,
): ExtractedIndicator[] {
  const out: ExtractedIndicator[] = [];
  const push = (indicator: ExtractedIndicator) => {
    if (
      !out.some(
        (other) =>
          other.type === indicator.type && other.value === indicator.value,
      )
    ) {
      out.push(indicator);
    }
  };
  for (const link of extraction.links) {
    push({
      type: link.isIp ? "ip" : "domain",
      value: link.registrable,
      display_value: link.registrable,
    });
    if (link.url)
      push({ type: "url", value: link.url, display_value: link.url });
  }
  for (const email of extraction.emails) {
    push({ type: "email", value: email.value, display_value: email.value });
  }
  for (const phone of extraction.phones) {
    push({
      type: "phone",
      value: phone.e164,
      display_value: formatUaePhone(phone.e164),
    });
  }
  for (const iban of extraction.ibans) {
    push({ type: "iban", value: iban.value, display_value: iban.display });
  }
  if (match.sender) {
    push(
      match.sender.kind === "number"
        ? {
            type: "phone",
            value: match.sender.value,
            display_value: formatUaePhone(match.sender.value),
          }
        : {
            type: "sms_sender",
            value: match.sender.value,
            display_value: match.sender.value,
          },
    );
  }
  return out;
}

// One call that runs every analyzer stage. The check pipeline runs the stages one by one
// so it can report progress; tests and simple callers use this.
export function analyzeText(
  text: string,
  registry: AnalyzerRegistry,
  options: { claimedSender?: string | null; seal?: SealState } = {},
): { extraction: Extraction; match: RegistryMatch; analysis: Analysis } {
  const extraction = extract(text);
  const match = matchRegistry(
    extraction,
    registry,
    options.claimedSender ?? null,
  );
  const analysis = analyze(extraction, match, registry, options.seal);
  return { extraction, match, analysis };
}
