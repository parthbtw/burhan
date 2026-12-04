import { CircleHelp, OctagonX, ShieldCheck, TriangleAlert, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import type { Severity, Verdict } from "@/lib/contracts";

// One status language for Verify and Command (docs/design/DESIGN.md section 3):
// always icon plus word plus colour, never colour alone, never the word "safe".
export type Tone = "ok" | "warn" | "danger" | "info" | "neutral" | "plain";

export const verdictTone: Record<Verdict, Tone> = {
  verified_official: "ok",
  suspicious: "warn",
  confirmed_fake: "danger",
  not_verified: "neutral",
};

export const verdictIcon: Record<Verdict, LucideIcon> = {
  verified_official: ShieldCheck,
  suspicious: TriangleAlert,
  confirmed_fake: OctagonX,
  not_verified: CircleHelp,
};

export const severityTone: Record<Severity, Tone> = {
  low: "neutral",
  medium: "warn",
  high: "danger",
  critical: "danger",
};

export const caseStatusTone: Record<string, Tone> = {
  new: "plain",
  triage: "plain",
  verified: "danger",
  action: "warn",
  monitoring: "info",
  closed: "ok",
};

export const takedownStatusTone: Record<string, Tone> = {
  draft: "plain",
  pending_approval: "plain",
  sent: "info",
  received: "info",
  in_progress: "info",
  action_taken: "ok",
  resolved: "ok",
  cant_act: "warn",
  need_info: "warn",
  escalated: "danger",
};

export const lookalikeRiskTone: Record<string, Tone> = {
  unregistered: "plain",
  watch: "neutral",
  warning: "warn",
  critical: "danger",
};

export const indicatorStatusTone: Record<string, Tone> = {
  unknown: "plain",
  suspicious: "warn",
  confirmed_fake: "danger",
  official: "ok",
  benign: "neutral",
  neutralized: "ok",
};

const pillClass: Record<Tone, string> = {
  ok: "b-pill b-pill--ok",
  warn: "b-pill b-pill--warn",
  danger: "b-pill b-pill--danger",
  info: "b-pill b-pill--info",
  neutral: "b-pill",
  plain: "b-pill b-pill--plain",
};

export function Pill({ tone = "neutral", icon: Icon, children }: { tone?: Tone; icon?: LucideIcon; children: ReactNode }) {
  return (
    <span className={pillClass[tone]}>
      {Icon ? <Icon className="b-icon" aria-hidden /> : null}
      {children}
    </span>
  );
}

export function VerdictPill({ verdict, label }: { verdict: Verdict; label: string }) {
  return (
    <Pill tone={verdictTone[verdict]} icon={verdictIcon[verdict]}>
      {label}
    </Pill>
  );
}

export const verdictCardClass: Record<Verdict, string> = {
  verified_official: "b-verdict b-verdict--ok",
  suspicious: "b-verdict b-verdict--warn",
  confirmed_fake: "b-verdict b-verdict--danger",
  not_verified: "b-verdict",
};
