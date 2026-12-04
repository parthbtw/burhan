"use client";

import type { ReactNode } from "react";
import { CircleAlert, RefreshCw } from "lucide-react";
import { useTranslations } from "next-intl";

// The three states every Verify screen needs (design V20): empty, loading, error with retry.

export function ErrorBanner({
  title,
  body,
  onRetry,
  retryLabel,
}: {
  title: string;
  body?: string;
  onRetry?: () => void;
  retryLabel?: string;
}) {
  const t = useTranslations("verify");
  return (
    <div className="b-banner b-banner--danger" role="alert">
      <CircleAlert className="b-icon" aria-hidden />
      <div className="v-grow v-stack-10">
        <div>
          <p className="b-row__title">{title}</p>
          {body ? <p>{body}</p> : null}
        </div>
        {onRetry ? (
          <div>
            <button className="b-btn b-btn--primary v-tap" type="button" onClick={onRetry}>
              <RefreshCw className="b-icon" aria-hidden />
              {retryLabel ?? t("states.retry")}
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function EmptyState({ title, body, action }: { title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="b-empty" role="status">
      <p className="b-empty__title">{title}</p>
      {body ? <p>{body}</p> : null}
      {action}
    </div>
  );
}

const ROW_WIDTHS: Array<[string, string]> = [
  ["46%", "88%"],
  ["38%", "76%"],
  ["52%", "82%"],
  ["44%", "70%"],
];

export function SkeletonRows({ rows = 3, pill = false }: { rows?: number; pill?: boolean }) {
  return (
    <div className="b-list">
      {ROW_WIDTHS.slice(0, rows).map(([title, sub]) => (
        <div className="b-row" key={title}>
          <div className="b-row__main v-stack-8">
            <span className="b-skel is-pulsing" style={{ width: title }} />
            <span className="b-skel is-pulsing" style={{ width: sub, height: 10 }} />
          </div>
          {pill ? <span className="b-skel is-pulsing v-skel-pill" /> : null}
        </div>
      ))}
    </div>
  );
}

// The result on a slow connection: verdict card, proof block, and warning sign rows as placeholders.
export function ResultSkeleton() {
  return (
    <>
      <div className="b-card v-skel-card">
        <div className="b-row-gap">
          <span className="b-skel is-pulsing v-skel-dot" />
          <span className="b-skel is-pulsing" style={{ width: 172, height: 24 }} />
        </div>
        <span className="b-skel is-pulsing" style={{ width: 148, height: 10 }} />
        <span className="b-skel is-pulsing" style={{ width: "100%" }} />
        <span className="b-skel is-pulsing" style={{ width: "72%" }} />
      </div>
      <div className="b-proof v-skel-proof">
        <span className="b-skel is-pulsing" style={{ width: 96, height: 10 }} />
        <span className="b-skel is-pulsing" style={{ width: "100%" }} />
        <span className="b-skel is-pulsing" style={{ width: "100%" }} />
        <span className="b-skel is-pulsing" style={{ width: "94%" }} />
        <span className="b-skel is-pulsing" style={{ width: "58%" }} />
      </div>
      <div className="v-stack-6">
        <span className="b-skel is-pulsing" style={{ width: 164, height: 18 }} />
        <SkeletonRows rows={3} pill />
      </div>
    </>
  );
}
