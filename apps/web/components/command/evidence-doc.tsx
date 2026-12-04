"use client";

import { Sparkles } from "lucide-react";
import { z } from "zod";
import { Ev } from "@/components/shared/evidence";
import { Pill } from "@/components/shared/status";
import type { EvidencePack } from "@/lib/contracts";
import { clockTime, fullStamp, percent, shortStamp } from "./format";
import { useT } from "./hooks";
import { EvidenceText } from "./text";
import { CopyButton, IndicatorStatusPill, Watermark } from "./ui";

// The pack content travels as a free record. This reads the parts the document shows and
// tolerates anything missing, so an older pack still opens.
const contentSchema = z.object({
  case: z
    .object({
      ref: z.string(),
      title: z.string(),
      summary: z.string().nullable().default(null),
      first_live_at: z.string().nullable().default(null),
      neutralized_at: z.string().nullable().default(null),
      impersonated_entity: z.object({ name_en: z.string() }).nullable().default(null),
    })
    .nullable()
    .default(null),
  reports: z
    .object({
      count: z.number(),
      first_report_at: z.string().nullable().default(null),
      by_language: z.object({ en: z.number(), ar: z.number() }).default({ en: 0, ar: 0 }),
    })
    .nullable()
    .default(null),
  indicators: z
    .array(
      z.object({
        type: z.string(),
        value: z.string(),
        status: z.string(),
        role: z.string(),
        first_seen_at: z.string().nullable().default(null),
      }),
    )
    .default([]),
  investigation: z
    .object({
      mode: z.string(),
      note: z.string().default(""),
      verdict_suggestion: z.string(),
      confidence: z.number(),
      summary_en: z.string(),
      key_findings: z
        .array(z.object({ text_en: z.string(), evidence_refs: z.array(z.string()).default([]) }))
        .default([]),
    })
    .nullable()
    .default(null),
  screenshots: z.array(z.object({ ref: z.string(), caption: z.string().default("") })).default([]),
  timeline: z
    .array(z.object({ at: z.string(), actor: z.string(), text: z.string().nullable().default(null) }))
    .default([]),
  verified_by: z.object({ name: z.string(), at: z.string() }).nullable().default(null),
  recipients: z.array(z.object({ partner: z.string(), request: z.string() })).default([]),
  legal_basis: z.string().default(""),
});

export type EvidenceContent = z.infer<typeof contentSchema>;

export function readEvidence(pack: EvidencePack): EvidenceContent {
  const parsed = contentSchema.safeParse(pack.content);
  return parsed.success ? parsed.data : contentSchema.parse({});
}

const stepRefs = (refs: string[]) => refs.map((ref) => ref.replace(/^step:/, "")).join(", ");

// The Evidence Pack as a print-ready document.
export function EvidenceDocument({ pack }: { pack: EvidencePack }) {
  const { t, rich } = useT("evidence.doc");
  const typeLabel = useT("case.indicators.type").t;
  const verdicts = useT("investigation.verdict").t;
  const content = readEvidence(pack);

  return (
    <article className="b-card b-stack c-print-doc" style={{ padding: 28, minWidth: 0 }}>
      <div className="b-spread" style={{ alignItems: "flex-start", flexWrap: "wrap" }}>
        <div>
          <h2 className="b-h2">{rich("title", { id: pack.id })}</h2>
          {content.case ? (
            <p className="b-small" style={{ marginTop: 4 }}>
              {rich("caseLine", {
                ref: content.case.ref,
                title: content.case.title,
                stamp: fullStamp(pack.created_at),
              })}
            </p>
          ) : null}
          {content.verified_by ? (
            <p className="b-small">
              {t("verifiedBy", {
                name: content.verified_by.name,
                stamp: shortStamp(content.verified_by.at),
              })}
            </p>
          ) : (
            <p className="b-small">{t("notVerified")}</p>
          )}
        </div>
        <Pill tone="plain">{t("version", { version: pack.version })}</Pill>
      </div>

      <div className="b-well b-spread" style={{ padding: "6px 6px 6px 16px" }}>
        <div style={{ minWidth: 0 }}>
          <p className="b-small">{t("sha")}</p>
          <p>
            <Ev>{pack.sha256}</Ev>
          </p>
        </div>
        <span className="c-noprint">
          <CopyButton text={pack.sha256} label={t("copySha")} />
        </span>
      </div>

      <div>
        <h3 className="b-h3">{t("summary")}</h3>
        <p style={{ marginTop: 4 }}>
          {content.case?.summary ? <EvidenceText text={content.case.summary} /> : t("noSummary")}{" "}
          {content.reports
            ? content.reports.first_report_at
              ? t("reportsLine", {
                  count: content.reports.count,
                  first: shortStamp(content.reports.first_report_at),
                  en: content.reports.by_language.en,
                  ar: content.reports.by_language.ar,
                })
              : t("reportsLinePlain", { count: content.reports.count })
            : null}
        </p>
      </div>

      <div>
        <h3 className="b-h3">{t("indicators")}</h3>
        <div className="b-tablewrap">
          <table className="b-table">
            <thead>
              <tr>
                <th scope="col">{t("col.value")}</th>
                <th scope="col">{t("col.type")}</th>
                <th scope="col">{t("col.status")}</th>
              </tr>
            </thead>
            <tbody>
              {content.indicators.map((indicator) => (
                <tr key={`${indicator.type}:${indicator.value}`}>
                  <td>
                    <Ev>{indicator.value}</Ev>
                  </td>
                  <td>
                    {indicator.role === "primary"
                      ? t("typePrimary", { type: typeLabel(indicator.type) })
                      : typeLabel(indicator.type)}
                  </td>
                  <td>
                    <IndicatorStatusPill status={indicator.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {content.investigation ? (
        <div>
          <div className="b-spread" style={{ flexWrap: "wrap" }}>
            <h3 className="b-h3">{t("findings")}</h3>
            <span className="b-row-gap">
              {content.investigation.mode === "replay" ? <Pill tone="plain">{t("replayed")}</Pill> : null}
              <span className="b-ai">
                <Sparkles className="b-icon" style={{ width: 14, height: 14 }} aria-hidden />
                {t("ai")}
              </span>
            </span>
          </div>
          <p style={{ marginTop: 4 }}>
            <span style={{ fontWeight: 500 }}>
              {t("suggestion", {
                verdict: verdicts(content.investigation.verdict_suggestion),
                pct: percent(content.investigation.confidence),
              })}
            </span>{" "}
            <EvidenceText text={content.investigation.summary_en} />
          </p>
          <ol
            style={{
              margin: "6px 0 0",
              padding: 0,
              listStyle: "none",
              display: "flex",
              flexDirection: "column",
              gap: 6,
            }}
          >
            {content.investigation.key_findings.map((item) => (
              <li key={item.text_en} className="b-spread" style={{ alignItems: "baseline" }}>
                <span>
                  <EvidenceText text={item.text_en} />
                </span>
                {item.evidence_refs.length > 0 ? (
                  <span className="b-small b-mono" style={{ flex: "none" }}>
                    {t("steps", { count: item.evidence_refs.length, refs: stepRefs(item.evidence_refs) })}
                  </span>
                ) : null}
              </li>
            ))}
          </ol>
          <p className="b-small" style={{ marginTop: 6 }}>
            {content.investigation.note}
          </p>
        </div>
      ) : (
        <div>
          <h3 className="b-h3">{t("findings")}</h3>
          <p className="b-muted" style={{ marginTop: 4 }}>
            {t("noFindings")}
          </p>
        </div>
      )}

      <div className="b-grid b-grid--2" style={{ gap: 20 }}>
        {content.screenshots.length > 0 ? (
          <div>
            <h3 className="b-h3">{t("screenshot")}</h3>
            <Watermark style={{ marginTop: 6, minHeight: 124 }} />
            <p className="b-small" style={{ marginTop: 4 }}>
              {content.screenshots[0].caption}
            </p>
          </div>
        ) : null}
        <div>
          <h3 className="b-h3">{t("timeline")}</h3>
          <dl className="b-kv" style={{ margin: "6px 0 0", gap: "4px 12px", fontSize: 13 }}>
            {content.timeline.map((event, index) => (
              <div key={`${event.at}-${index}`} style={{ display: "contents" }}>
                <dt>{shortStamp(event.at)}</dt>
                <dd>{event.text ? <EvidenceText text={event.text} /> : event.actor}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>

      <div style={{ paddingTop: 12, borderTop: "1px solid var(--b-rule)" }}>
        {content.recipients.length > 0 ? (
          <p className="b-small">
            {t("recipients", { names: content.recipients.map((item) => item.partner).join(", ") })}
          </p>
        ) : null}
        <p style={{ marginTop: 4 }}>{content.legal_basis}</p>
        <p className="b-small" style={{ marginTop: 4 }}>
          {t("simulated", { time: clockTime(pack.created_at) })}
        </p>
      </div>
    </article>
  );
}
