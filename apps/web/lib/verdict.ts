// Verdict rules, as pure functions.
// The models and rules decide scores. A person decides what is confirmed: the only way to
// reach confirmed_fake is an indicator that a human analyst already confirmed (rule 4).
import type {
  Confidence,
  RedFlagCategory,
  SealResult,
  Severity,
  Verdict,
} from "@/lib/contracts";

export const SEVERITY_WEIGHTS: Record<Severity, number> = {
  low: 0.05,
  medium: 0.15,
  high: 0.3,
  critical: 0.5,
};

export const SEVERITY_ORDER: Record<Severity, number> = {
  critical: 3,
  high: 2,
  medium: 1,
  low: 0,
};

// Bands are configurable. Tune them on validation data once the real models exist.
export const RISK_BANDS = { suspicious_high: 0.7, suspicious: 0.4 } as const;
export const MAX_REASONS = 5;

export type LookalikeSignal = "close_match" | "combosquat" | "none";
export type RiskBand = "suspicious_high" | "suspicious" | "not_verified";

export interface FlagInput {
  category: RedFlagCategory;
  severity: Severity;
}

export interface RiskInput {
  // Calibrated model probabilities, 0 when a model does not apply.
  s_url: number;
  s_msg: number;
  red_flags: FlagInput[];
  lookalike: LookalikeSignal;
}

export interface RiskComponents {
  s_url: number;
  s_msg: number;
  s_flags: number;
  s_lookalike: number;
}

function clamp01(value: number): number {
  if (Number.isNaN(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

// Rule 5.
export function fuseRisk(input: RiskInput): {
  risk: number;
  components: RiskComponents;
} {
  const s_url = clamp01(input.s_url);
  const s_msg = clamp01(input.s_msg);
  const s_flags = Math.min(
    0.9,
    input.red_flags.reduce(
      (sum, flag) => sum + SEVERITY_WEIGHTS[flag.severity],
      0,
    ),
  );
  const s_lookalike =
    input.lookalike === "close_match"
      ? 0.8
      : input.lookalike === "combosquat"
        ? 0.6
        : 0;
  const risk =
    1 - (1 - s_url) * (1 - s_msg) * (1 - s_flags) * (1 - s_lookalike);
  return {
    risk: Math.round(clamp01(risk) * 10000) / 10000,
    components: { s_url, s_msg, s_flags, s_lookalike },
  };
}

// Rule 6.
export function bandForRisk(risk: number): RiskBand {
  if (risk >= RISK_BANDS.suspicious_high) return "suspicious_high";
  if (risk >= RISK_BANDS.suspicious) return "suspicious";
  return "not_verified";
}

// Rule 7, for verdicts that come from the risk score: the further from 0.5, the surer.
export function confidenceForRisk(risk: number): Confidence {
  // Rounded so that 0.7 and 0.3 sit exactly on the boundary despite floating point.
  const distance = Math.round(Math.abs(risk - 0.5) * 10000) / 10000;
  if (distance >= 0.4) return "high";
  if (distance >= 0.2) return "medium";
  return "low";
}

// One thing the message points at: a link, the sender, or a phone number.
//   official: matches an active, verified channel in the Official Registry
//   listed:   matches a channel that is still a demo placeholder (proves nothing either way)
//   none:     not in the Registry
export interface RegistryItem {
  kind: "link" | "sender" | "number";
  value: string;
  registry: "official" | "listed" | "none";
}

export interface ConfirmedMatch {
  indicator: string;
  case_ref: string | null;
  confirmed_at: string | null;
}

export interface VerdictInput extends RiskInput {
  items: RegistryItem[];
  // Result of checking a Burhan code found in the content, or null when there is no code.
  seal: SealResult | null;
  // The content claims to come from an entity that seals its messages, and carries no code.
  gov_claim_without_seal: boolean;
  // An indicator in the content that a human analyst already confirmed as fake.
  confirmed: ConfirmedMatch | null;
}

export type VerdictRule =
  | "registry_match"
  | "seal_valid"
  | "seal_failed"
  | "confirmed_indicator"
  | "no_seal_gov_claim"
  | "risk_score";

export interface VerdictDecision {
  verdict: Verdict;
  rule: VerdictRule;
  risk: number;
  band: RiskBand;
  confidence: Confidence;
  components: RiskComponents;
  confirmed: ConfirmedMatch | null;
}

const SEAL_FAILURES: readonly SealResult[] = [
  "text_mismatch",
  "sender_mismatch",
  "expired",
  "revoked",
  "unknown",
];

// Rules 1 to 7, in order.
export function decideVerdict(input: VerdictInput): VerdictDecision {
  const { risk, components } = fuseRisk(input);
  const band = bandForRisk(risk);
  const base = { risk, band, components, confirmed: null };
  const ruled = (verdict: Verdict, rule: VerdictRule): VerdictDecision => ({
    ...base,
    verdict,
    rule,
    // Rule 7: verdicts from the Registry, a Seal, or a confirmed indicator are high confidence.
    confidence: "high",
  });

  // Rule 1: everything the message points at is official, and nothing serious is wrong.
  const serious = input.red_flags.some(
    (flag) => flag.severity === "high" || flag.severity === "critical",
  );
  const hasOfficial = input.items.some((item) => item.registry === "official");
  const allKnown = input.items.every((item) => item.registry !== "none");
  const sealFailed = input.seal !== null && SEAL_FAILURES.includes(input.seal);
  if (hasOfficial && allKnown && !serious && !sealFailed) {
    return ruled("verified_official", "registry_match");
  }

  // Rule 2: a valid Seal whose text matches.
  if (input.seal === "valid_match")
    return ruled("verified_official", "seal_valid");

  // Rule 3: a Burhan code that does not hold up is detection, not human confirmation,
  // so it is Suspicious and never Confirmed Fake.
  if (sealFailed) return ruled("suspicious", "seal_failed");

  // Rule 4: only a human-confirmed indicator makes a Confirmed Fake.
  if (input.confirmed) {
    return {
      ...ruled("confirmed_fake", "confirmed_indicator"),
      confirmed: input.confirmed,
    };
  }

  // Rules 5 and 6: the risk score decides between Suspicious and Not verified.
  if (band !== "not_verified") {
    return {
      ...base,
      verdict: "suspicious",
      rule: "risk_score",
      confidence: confidenceForRisk(risk),
    };
  }

  // Section 11.2: a government claim without a Seal is Suspicious even when nothing else is.
  if (input.gov_claim_without_seal)
    return ruled("suspicious", "no_seal_gov_claim");

  return {
    ...base,
    verdict: "not_verified",
    rule: "risk_score",
    confidence: confidenceForRisk(risk),
  };
}

// Rule 8: at most five reasons, the most severe first, and never an empty list.
export function selectReasons<T extends { severity: Severity }>(
  reasons: T[],
  fallback: T,
): T[] {
  const ordered = reasons
    .map((reason, index) => ({ reason, index }))
    .sort(
      (a, b) =>
        SEVERITY_ORDER[b.reason.severity] - SEVERITY_ORDER[a.reason.severity] ||
        a.index - b.index,
    )
    .map((entry) => entry.reason)
    .slice(0, MAX_REASONS);
  return ordered.length > 0 ? ordered : [fallback];
}
