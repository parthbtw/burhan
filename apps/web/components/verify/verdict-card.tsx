"use client";

import { useId } from "react";
import { useTranslations } from "next-intl";
import { verdictCardClass, verdictIcon } from "@/components/shared/status";
import type { Confidence, Verdict } from "@/lib/contracts";
import { EvText } from "./evidence-text";
import { cx } from "./format";

const SEGMENTS_ON: Record<Confidence, number> = { low: 1, medium: 2, high: 3 };

// The answer, never a score: icon plus word plus colour, the summary, and confidence in words
// backed by three segments (DESIGN.md section 3).
export function VerdictCard({
  verdict,
  title,
  summary,
  confidence,
}: {
  verdict: Verdict;
  title: string;
  summary: string;
  confidence: Confidence;
}) {
  const status = useTranslations("status");
  const titleId = useId();
  const Icon = verdictIcon[verdict];
  return (
    <section className={verdictCardClass[verdict]} aria-labelledby={titleId}>
      <div className="b-verdict__head">
        <Icon className="b-icon b-icon--lg" aria-hidden />
        <h1 className="b-verdict__title" id={titleId}>
          {title}
        </h1>
      </div>
      <p className="b-verdict__summary">
        <EvText text={summary} />
      </p>
      <div className="b-conf">
        <span className="b-conf__bar" aria-hidden="true">
          {[0, 1, 2].map((segment) => (
            <span key={segment} className={cx("b-conf__seg", segment < SEGMENTS_ON[confidence] && "is-on")} />
          ))}
        </span>
        {status(`confidence.${confidence}`)}
      </div>
    </section>
  );
}
