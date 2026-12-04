"use client";

import { useId, type ReactNode } from "react";
import { ExternalLink } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Ev } from "@/components/shared/evidence";
import { Pill } from "@/components/shared/status";
import type { CheckResult, DirectoryEntity } from "@/lib/contracts";
import { cx, displayUrl, formatDate, hostOf, pick, toHref } from "./format";
import { useEntity } from "./use-api";

export type OfficialAlternative = NonNullable<CheckResult["official_alternative"]>;
type Channel = DirectoryEntity["channels"][number];

const ev = (chunks: ReactNode) => <Ev>{chunks}</Ev>;

function sameValue(a: string, b: string): boolean {
  return displayUrl(a).toLowerCase() === displayUrl(b).toLowerCase();
}

export function findChannel(entity: DirectoryEntity | null, value: string): Channel | null {
  if (!entity) return null;
  return (
    entity.channels.find((channel) => sameValue(channel.value, value) || sameValue(channel.display_value, value)) ??
    null
  );
}

// The entity's verified website: the Registry channel when there is one, else the entity record itself.
export function websiteOf(entity: DirectoryEntity | null): { value: string; sourceUrl: string | null; verifiedAt: string | null } | null {
  if (!entity) return null;
  const channel = entity.channels.find(
    (candidate) =>
      (candidate.channel_type === "website_url" || candidate.channel_type === "domain") && !candidate.is_placeholder,
  );
  if (channel) return { value: channel.value, sourceUrl: channel.source_url, verifiedAt: channel.verified_at };
  if (entity.website_url) return { value: entity.website_url, sourceUrl: entity.source_url, verifiedAt: entity.verified_at };
  return null;
}

// "Verified 9 Nov 2026. Source: fujairah.ae/..." Every official channel shows where it came from.
export function SourceLine({
  verifiedAt,
  sourceUrl,
  lead,
}: {
  verifiedAt: string | null;
  sourceUrl: string | null;
  lead?: string;
}) {
  const t = useTranslations("verify.official");
  const locale = useLocale();
  const date = formatDate(verifiedAt, locale);
  if (!date && !sourceUrl && !lead) return null;
  return (
    <p className="b-source">
      {lead ? `${lead} ` : null}
      {date ? `${t("verified", { date })} ` : null}
      {sourceUrl ? t.rich("source", { ev, source: displayUrl(sourceUrl) }) : null}
    </p>
  );
}

export function OpenOfficial({ value, className }: { value: string; className?: string }) {
  const t = useTranslations("verify.official");
  return (
    <a className={cx("b-btn", className)} href={toHref(value)} target="_blank" rel="noopener noreferrer">
      <span>{t.rich("open", { ev, host: hostOf(value) })}</span>
      <ExternalLink className="b-icon b-icon--dir" aria-hidden />
    </a>
  );
}

// One official channel with its source: the card under "Go to the real one" (design V04) and
// "Official channel" (design V08).
export function ChannelCard({
  heading,
  title,
  value,
  isWebsite,
  isPlaceholder,
  sourceUrl,
  verifiedAt,
}: {
  heading: string;
  title: string;
  value: string;
  isWebsite: boolean;
  isPlaceholder: boolean;
  sourceUrl: string | null;
  verifiedAt: string | null;
}) {
  const status = useTranslations("status");
  const headingId = useId();
  return (
    <section className="b-card b-tile--mint-soft v-stack-12" aria-labelledby={headingId}>
      <h2 className="b-h2" id={headingId}>
        {heading}
      </h2>
      <div>
        <p className="b-row__title">{title}</p>
        <p>
          <Ev>{isWebsite ? displayUrl(value) : value}</Ev>
        </p>
      </div>
      {isPlaceholder ? (
        <div>
          <Pill tone="plain">{status("labels.demoPlaceholder")}</Pill>
        </div>
      ) : (
        <SourceLine verifiedAt={verifiedAt} sourceUrl={sourceUrl} />
      )}
      {isWebsite && !isPlaceholder ? <OpenOfficial value={value} className="b-btn--lg b-btn--block" /> : null}
    </section>
  );
}

// The genuine channel the check result points to. The Registry adds the date it was verified.
export function OfficialCard({ alternative, heading }: { alternative: OfficialAlternative; heading: string }) {
  const locale = useLocale();
  const { data: entity } = useEntity(alternative.entity_slug);
  const channel = findChannel(entity, alternative.value);
  return (
    <ChannelCard
      heading={heading}
      title={pick(alternative.label, locale)}
      value={alternative.value}
      isWebsite={alternative.channel_type === "website_url" || alternative.channel_type === "domain"}
      isPlaceholder={alternative.is_placeholder}
      sourceUrl={alternative.source_url ?? channel?.source_url ?? null}
      verifiedAt={channel?.verified_at ?? null}
    />
  );
}
