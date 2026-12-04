import "server-only";
// The citizen check: read the text, look it up in the
// Official Registry and the Seals, inspect the addresses, look for confirmed reports,
// then apply the verdict rules and write the reasons.
// The raw text is never stored here. Only an anonymous check record is kept.
import type {
  AnalyzeMessageResponse,
  AnalyzeUrlResponse,
  Bilingual,
  CheckRequest,
  CheckResult,
  CheckStepId,
  IndicatorType,
  RedFlag,
  RedFlagCategory,
  SealVerifyResponse,
  Severity,
} from "@/lib/contracts";
import { engine } from "@/lib/engine";
import { logger } from "@/lib/logger";
import { sha256Hex } from "@/lib/seal/canonical";
import { verifySealCode } from "@/lib/seal/service";
import {
  decideVerdict,
  selectReasons,
  type ConfirmedMatch,
  type RegistryItem,
} from "@/lib/verdict";
import {
  analyze,
  extract,
  matchRegistry,
  normalizeUaePhone,
  type Analysis,
  type AnalyzerRegistry,
  type RegistryMatch,
  type SealState,
} from "./analyzer";
import {
  flagExplanation,
  flagReason,
  REASONS,
  SUMMARIES,
  VERDICT_TITLES,
} from "./copy";
import { explainReasons } from "./explain";
import { sealCopy } from "@/lib/seal/messages";
import { getStore, mutate, nextId } from "./store";
import type {
  CaseRow,
  EntityRow,
  IndicatorRow,
  IndicatorStatus,
} from "./types";
import { reportCount } from "./views";

export type StepListener = (
  id: CheckStepId,
  status: "started" | "done",
) => void | Promise<void>;

export interface CheckOptions {
  now?: Date;
  // false for internal re-checks (reports, Ask Burhan): no check record, no seal log entry.
  record?: boolean;
  onStep?: StepListener;
  // true runs only the local stand-in analyzer; false also asks the Burhan Engine and falls
  // back to the stand-in when the engine fails or is slow.
  useLocalAnalyzer: boolean;
}

function hostOf(value: string): string | null {
  const trimmed = value.trim().toLowerCase();
  const withoutScheme = trimmed.replace(/^[a-z]+:\/\//, "");
  const host = withoutScheme.split(/[/?#]/)[0].replace(/:\d+$/, "");
  return host.includes(".") ? host : null;
}

// The slice of the Official Registry the analyzer needs. A channel counts as verified only
// with a source and a verification date (rule 3.5.7). Placeholders never prove anything.
export function buildAnalyzerRegistry(): AnalyzerRegistry {
  const store = getStore();
  const registry: AnalyzerRegistry = {
    domains: [],
    senders: [],
    phones: [],
    entities: store.entities.map((entity) => ({
      slug: entity.slug,
      seal_adopted: entity.seal_adopted,
      aliases: entity.aliases,
    })),
  };
  for (const channel of store.channels) {
    if (channel.status !== "active") continue;
    const entity = store.entities.find((row) => row.id === channel.entity_id);
    if (!entity) continue;
    const verified =
      !channel.is_placeholder &&
      Boolean(channel.source_url) &&
      Boolean(channel.verified_at);
    const base = { entity_slug: entity.slug, verified };
    switch (channel.channel_type) {
      case "domain":
      case "website_url":
      case "payment_page":
      case "email_domain": {
        const host = hostOf(channel.value);
        if (host) registry.domains.push({ domain: host, ...base });
        break;
      }
      case "sms_sender_id":
        registry.senders.push({
          sender_id: channel.value.toUpperCase(),
          ...base,
        });
        break;
      case "phone_number": {
        const e164 = normalizeUaePhone(channel.value);
        if (e164) registry.phones.push({ e164, ...base });
        break;
      }
      default:
        break;
    }
  }
  return registry;
}

// The check waits at most this long for the engine, then uses the local stand-in instead,
// so a slow or stopped engine never breaks a citizen check.
// A local engine answers in milliseconds; a hosted one (the Hugging Face Space) needs a network
// round trip, so the deployed app raises this with ENGINE_CHECK_TIMEOUT_MS.
export const ENGINE_CHECK_TIMEOUT_MS =
  Number(process.env.ENGINE_CHECK_TIMEOUT_MS) > 0
    ? Number(process.env.ENGINE_CHECK_TIMEOUT_MS)
    : 2_500;

// Warning signs the engine reads from the words alone. Link, Seal, and Registry signs stay
// with the web side, which holds the Registry and the Seal records.
const ENGINE_TEXT_CATEGORIES: ReadonlySet<RedFlagCategory> = new Set([
  "urgency",
  "threat_penalty",
  "reward_lure",
  "payment_request",
  "credential_request",
  "hidden_characters",
]);

export interface EngineAnswers {
  message: AnalyzeMessageResponse;
  url: AnalyzeUrlResponse | null;
}

// Combines the local analysis (Registry, look-alike, and Seal signs) with the engine's model
// scores and phrase detectors. The verdict rules stay on the web side: the engine only adds
// probabilities and warning signs, never a Confirmed fake.
// The engine counts offsets in Unicode code points; JavaScript strings use UTF-16 units. They only
// differ after a character outside the Basic Multilingual Plane, such as an emoji.
export function codePointToUtf16(text: string, index: number): number {
  let units = 0;
  let points = 0;
  for (const char of text) {
    if (points >= index) break;
    units += char.length;
    points += 1;
  }
  return units;
}

export function mergeEngineAnalysis(
  local: Analysis,
  answers: EngineAnswers,
  bare: boolean,
  text?: string,
): Analysis {
  const engineFlags = answers.message.red_flags
    .filter((flag) => ENGINE_TEXT_CATEGORIES.has(flag.category))
    .map((flag) =>
      text === undefined
        ? flag
        : {
            ...flag,
            start: codePointToUtf16(text, flag.start),
            end: codePointToUtf16(text, flag.end),
          },
    );
  const red_flags = [
    ...local.red_flags.filter(
      (flag) => !ENGINE_TEXT_CATEGORIES.has(flag.category),
    ),
    ...engineFlags,
  ].sort((a, b) => a.start - b.start || a.end - b.end);
  return {
    ...local,
    red_flags,
    s_url: answers.url ? answers.url.score : local.s_url,
    // A bare link or number is not a message, so the message score does not apply.
    s_msg: bare ? 0 : answers.message.score,
    model_versions: {
      url: answers.url ? answers.url.model_version : null,
      message: bare ? null : answers.message.model_version,
    },
  };
}

function engineRegistry(registry: AnalyzerRegistry) {
  return {
    official_domains: registry.domains
      .filter((row) => row.verified)
      .map((row) => ({ domain: row.domain, entity_slug: row.entity_slug })),
    official_senders: registry.senders
      .filter((row) => row.verified)
      .map((row) => ({
        sender_id: row.sender_id,
        entity_slug: row.entity_slug,
      })),
    seal_adopted_entities: registry.entities
      .filter((row) => row.seal_adopted)
      .map((row) => row.slug),
  };
}

// Asks the Burhan Engine for the model scores and phrase detectors, both calls in parallel.
export async function askEngine(
  text: string,
  claimedSender: string | null,
  match: RegistryMatch,
  registry: AnalyzerRegistry,
  timeoutMs: number = ENGINE_CHECK_TIMEOUT_MS,
): Promise<EngineAnswers> {
  const context = engineRegistry(registry);
  const risky = match.links.find((entry) => entry.registry === "none");
  const target = risky ? (risky.link.url ?? risky.link.host) : null;
  const options = { timeoutMs };
  const [message, url] = await Promise.all([
    engine.analyzeMessage(
      { text, claimed_sender: claimedSender, registry: context },
      options,
    ),
    target
      ? engine.analyzeUrl({ url: target, registry: context }, options)
      : Promise.resolve(null),
  ]);
  return { message, url };
}

interface ConfirmedHit {
  match: ConfirmedMatch;
  indicator: IndicatorRow;
  caseRow: CaseRow | null;
}

// An indicator a human analyst confirmed stays confirmed after it is taken down.
function isHumanConfirmed(row: IndicatorRow): boolean {
  return (
    row.confirmed_at !== null &&
    (row.status === "confirmed_fake" || row.status === "neutralized")
  );
}

function findConfirmed(
  indicators: Array<{ type: IndicatorType; value: string }>,
): ConfirmedHit | null {
  const store = getStore();
  for (const item of indicators) {
    const row = store.indicators.find(
      (other) => other.type === item.type && other.value === item.value,
    );
    if (!row || !isHumanConfirmed(row)) continue;
    const caseIds = store.caseIndicators
      .filter((link) => link.indicator_id === row.id)
      .map((link) => link.case_id);
    const related = store.cases
      .filter((caseRow) => caseIds.includes(caseRow.id))
      // An open case first, then the most recent.
      .sort(
        (a, b) =>
          Number(a.status === "closed") - Number(b.status === "closed") ||
          b.created_at.localeCompare(a.created_at),
      );
    const caseRow = related[0] ?? null;
    return {
      indicator: row,
      caseRow,
      match: {
        indicator: row.display_value,
        case_ref: caseRow?.ref ?? null,
        confirmed_at: row.confirmed_at,
      },
    };
  }
  return null;
}

function shortName(entity: EntityRow): Bilingual {
  return { en: entity.short_name_en, ar: entity.short_name_ar };
}

function officialAlternative(
  entity: EntityRow | null,
): CheckResult["official_alternative"] {
  if (!entity) return null;
  const channel = getStore()
    .channels.filter(
      (row) =>
        row.entity_id === entity.id &&
        row.status === "active" &&
        !row.is_placeholder &&
        (row.channel_type === "website_url" || row.channel_type === "domain"),
    )
    .sort(
      (a, b) =>
        Number(b.channel_type === "website_url") -
        Number(a.channel_type === "website_url"),
    )[0];
  if (!channel) return null;
  return {
    entity_slug: entity.slug,
    channel_type: channel.channel_type,
    value: channel.value,
    label: {
      en: channel.label_en ?? `Official website of ${entity.short_name_en}`,
      ar: channel.label_ar ?? `الموقع الرسمي لـ ${entity.short_name_ar}`,
    },
    source_url: channel.source_url,
    is_placeholder: channel.is_placeholder,
  };
}

function sealStateFor(seal: SealVerifyResponse | null): SealState {
  if (!seal) return { kind: "none" };
  if (seal.result === "valid_match" || seal.result === "valid_code_only") {
    return { kind: "valid" };
  }
  return {
    kind: "failed",
    reason_code: `seal_${seal.result}`,
    severity:
      seal.result === "text_mismatch" || seal.result === "sender_mismatch"
        ? "critical"
        : "high",
  };
}

interface Reason {
  code: string;
  en: string;
  ar: string;
  severity: Severity;
}

export async function runCheck(
  input: CheckRequest,
  options: CheckOptions,
): Promise<CheckResult> {
  const now = options.now ?? new Date();
  const record = options.record !== false;
  const step = async (id: CheckStepId, status: "started" | "done") => {
    if (options.onStep) await options.onStep(id, status);
  };
  const text = input.text;
  const claimedSender = input.claimed_sender?.trim() || null;
  const store = getStore();

  // 1. Read: normalize the text and pull out links, numbers, accounts, and a Burhan code.
  await step("read", "started");
  const extraction = extract(text);
  await step("read", "done");

  // 2. Registry: compare with the Official Registry and check a Burhan code if there is one.
  await step("registry", "started");
  const registry = buildAnalyzerRegistry();
  const match = matchRegistry(extraction, registry, claimedSender);
  const seal: SealVerifyResponse | null = extraction.seal
    ? verifySealCode(
        { code: extraction.seal.code, text, sender: claimedSender },
        now,
        { log: record },
      )
    : null;
  await step("registry", "done");

  // 3. Address: look-alike checks on every link, warning phrases, and the two scores.
  await step("address", "started");
  const local = analyze(extraction, match, registry, sealStateFor(seal));
  let analysis: Analysis = local;
  if (!options.useLocalAnalyzer) {
    const started = Date.now();
    try {
      const answers = await askEngine(text, claimedSender, match, registry);
      analysis = mergeEngineAnalysis(local, answers, extraction.bare, text);
    } catch (error) {
      // The stand-in result stands. Only the error kind and timing are logged, never the text.
      logger.warn("engine check failed; using the local analyzer", {
        error: error instanceof Error ? error.name : "unknown",
        elapsed_ms: Date.now() - started,
      });
    }
  }
  await step("address", "done");

  // 4. Reports: does anything here match an indicator a human analyst confirmed?
  await step("reports", "started");
  const storable = analysis.indicators.filter((item) => item.type !== "url");
  const confirmed = findConfirmed(storable);
  await step("reports", "done");

  // 5. Reasons: fuse the risk, apply the verdict rules in order, and explain.
  await step("reasons", "started");
  const items: RegistryItem[] = [
    ...match.links.map((entry): RegistryItem => ({
      kind: "link",
      value: entry.link.host,
      registry: entry.registry,
    })),
    ...match.phones.map((entry): RegistryItem => ({
      kind: "number",
      value: entry.phone.e164,
      registry: entry.registry,
    })),
  ];
  if (match.sender) {
    items.push({
      kind: match.sender.kind,
      value: match.sender.value,
      registry: match.sender.registry,
    });
  }
  const govClaimWithoutSeal = match.govClaim !== null && !extraction.seal;
  const decision = decideVerdict({
    items,
    red_flags: analysis.red_flags,
    seal: seal?.result ?? null,
    gov_claim_without_seal: govClaimWithoutSeal,
    confirmed: confirmed?.match ?? null,
    s_url: analysis.s_url,
    s_msg: analysis.s_msg,
    lookalike: analysis.lookalike,
  });

  const language = input.language ?? analysis.language;
  const officialDomain = analysis.nearest_official?.official_domain ?? null;
  const flagContext = { official: officialDomain, language: analysis.language };

  const entityBySlug = (slug: string | null | undefined) =>
    slug ? (store.entities.find((row) => row.slug === slug) ?? null) : null;
  const impersonated =
    (confirmed?.caseRow
      ? (store.entities.find(
          (row) => row.id === confirmed.caseRow?.impersonated_entity_id,
        ) ?? null)
      : null) ??
    entityBySlug(analysis.nearest_official?.entity_slug) ??
    entityBySlug(match.govClaim?.entity_slug);

  const reasons: Reason[] = [];
  const officialItems = [
    ...match.links.filter((entry) => entry.registry === "official"),
  ];
  if (decision.rule === "confirmed_indicator" && confirmed) {
    reasons.push({
      code: "confirmed_indicator",
      ...REASONS.confirmedIndicator(
        confirmed.indicator.type,
        confirmed.indicator.display_value,
        confirmed.match.case_ref,
      ),
      severity: "critical",
    });
  }
  // A valid Seal is the strongest proof, so it leads even when the Registry rule fired first.
  const sealProves =
    decision.verdict === "verified_official" && seal?.result === "valid_match";
  if (sealProves && seal?.entity) {
    reasons.push({
      code: "seal_valid",
      ...REASONS.sealValid(seal.entity.name),
      severity: "critical",
    });
  }
  if (decision.verdict === "verified_official") {
    const seen = new Set<string>();
    for (const entry of officialItems) {
      const entity = entityBySlug(entry.entity_slug);
      if (!entity || seen.has(entry.link.host)) continue;
      seen.add(entry.link.host);
      reasons.push({
        code: "official_match",
        ...REASONS.officialMatch(entry.link.host, shortName(entity)),
        severity: "high",
      });
    }
  }
  // One reason per kind of warning sign, however many times it appears.
  const seenCategories = new Set<string>();
  for (const flag of analysis.red_flags) {
    if (seenCategories.has(flag.category)) continue;
    seenCategories.add(flag.category);
    reasons.push({
      code: flag.category,
      ...flagReason(flag, flagContext),
      severity: flag.severity,
    });
  }
  for (const entry of match.links) {
    if (entry.registry !== "listed") continue;
    reasons.push({
      code: "listed_unverified",
      ...REASONS.listedUnverified(entry.link.host),
      severity: "low",
    });
  }
  const finalReasons = selectReasons(reasons, {
    code: "not_in_registry",
    ...REASONS.notInRegistry,
    severity: "low",
  }).map(({ code, en, ar }) => ({ code, en, ar }));
  // Citizen checks get plain-language wording from the fast model when it is available.
  // The verdict is already fixed here; on any problem the template reasons stay.
  const shownReasons = record
    ? (
        await explainReasons({
          verdict: decision.verdict,
          reasons: finalReasons,
          entity: impersonated ? impersonated.short_name_en : null,
        })
      ).reasons
    : finalReasons;

  let summary: Bilingual;
  switch (sealProves ? "seal_valid" : decision.rule) {
    case "registry_match": {
      const entity = entityBySlug(officialItems[0]?.entity_slug);
      summary = SUMMARIES.registryMatch(entity ? shortName(entity) : null);
      break;
    }
    case "seal_valid":
      summary = sealCopy("valid_match", seal?.entity?.name ?? null).message;
      break;
    case "seal_failed":
      summary = seal ? seal.message : SUMMARIES.suspicious;
      break;
    case "confirmed_indicator":
      summary = SUMMARIES.confirmedFake(
        impersonated ? shortName(impersonated) : null,
      );
      break;
    case "no_seal_gov_claim":
      summary = sealCopy("no_seal_gov_claim", null).message;
      break;
    default:
      summary =
        decision.band === "suspicious_high"
          ? SUMMARIES.suspiciousHigh
          : decision.band === "suspicious"
            ? SUMMARIES.suspicious
            : SUMMARIES.notVerified;
  }

  const drawable = (flag: RedFlag) =>
    flag.end > flag.start && flag.matched_text !== "";
  const statusOf = (type: IndicatorType, value: string): IndicatorStatus => {
    const official =
      (type === "domain" &&
        match.links.some(
          (entry) =>
            entry.link.registrable === value && entry.registry === "official",
        )) ||
      (type === "phone" &&
        match.phones.some(
          (entry) =>
            entry.phone.e164 === value && entry.registry === "official",
        ));
    if (official) return "official";
    const row = store.indicators.find(
      (other) => other.type === type && other.value === value,
    );
    if (!row) return "unknown";
    // A confirmed fake that was taken down is still shown as a confirmed fake to citizens.
    return row.status === "neutralized" && row.confirmed_at
      ? "confirmed_fake"
      : row.status;
  };

  const inputType =
    input.input_type ??
    (extraction.bare
      ? extraction.links.length > 0
        ? "link"
        : "phone"
      : "sms");

  const result: CheckResult = {
    check_id: record ? nextId("chk") : "chk-internal",
    input_type: inputType,
    text,
    verdict: decision.verdict,
    // A score is never certainty, so it is shown as 0.99 at most.
    risk_score: Math.min(0.99, Math.round(decision.risk * 100) / 100),
    confidence: decision.confidence,
    title: VERDICT_TITLES[decision.verdict],
    summary,
    reasons: shownReasons,
    highlights: analysis.red_flags.filter(drawable).map((flag) => ({
      start: flag.start,
      end: flag.end,
      text: flag.matched_text,
      category: flag.category,
      severity: flag.severity,
      explanation: flagExplanation(flag, flagContext),
    })),
    official_alternative:
      decision.verdict === "verified_official"
        ? null
        : officialAlternative(impersonated),
    seal,
    case_ref: decision.confirmed?.case_ref ?? null,
    indicators: storable.map((item) => ({
      type: item.type,
      value: item.value,
      status: statusOf(item.type, item.value),
    })),
    model_versions: analysis.model_versions,
    risk_band:
      decision.verdict === "suspicious"
        ? decision.band === "suspicious_high"
          ? "suspicious_high"
          : "suspicious"
        : decision.verdict === "not_verified"
          ? "not_verified"
          : null,
    confirmed_at: decision.confirmed?.confirmed_at ?? null,
    report_count:
      decision.confirmed && confirmed?.caseRow
        ? reportCount(confirmed.caseRow)
        : null,
  };

  if (record) {
    mutate((draft) => {
      draft.checks.push({
        id: result.check_id,
        created_at: now.toISOString(),
        input_type: inputType,
        verdict: result.verdict,
        risk_score: result.risk_score,
        // Hashes only: enough for statistics, useless for reading what was checked.
        indicator_hashes: storable.map((item) =>
          sha256Hex(`${item.type}:${item.value}`),
        ),
        language,
        is_demo: true,
      });
    });
  }
  await step("reasons", "done");
  return result;
}
