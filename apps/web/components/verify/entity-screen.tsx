"use client";

import { useId, type ReactNode } from "react";
import Link from "next/link";
import {
  AtSign,
  CreditCard,
  ExternalLink,
  Globe,
  Mail,
  MessageSquareText,
  Phone,
  Smartphone,
  Stamp,
  type LucideIcon,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Ev } from "@/components/shared/evidence";
import { Pill } from "@/components/shared/status";
import type { DirectoryEntity } from "@/lib/contracts";
import { displayUrl, formatDate, hostOf, toHref } from "./format";
import { SkeletonReveal } from "./motion";
import { Screen } from "./screen";
import { EmptyState, ErrorBanner, SkeletonRows } from "./states";
import { useEntity } from "./use-api";

type Channel = DirectoryEntity["channels"][number];
type GroupKey = "website" | "sender" | "hotline" | "email" | "payment" | "apps" | "social";

// Rows always shown (website, sender name, hotline, apps, social) say "None listed" when empty;
// email and payment rows appear only when the Registry has them.
const GROUPS: Array<{ key: GroupKey; types: Channel["channel_type"][]; icon: LucideIcon; always: boolean }> = [
  { key: "website", types: ["website_url", "domain"], icon: Globe, always: true },
  { key: "sender", types: ["sms_sender_id"], icon: MessageSquareText, always: true },
  { key: "hotline", types: ["phone_number"], icon: Phone, always: true },
  { key: "email", types: ["email_domain"], icon: Mail, always: false },
  { key: "payment", types: ["payment_page"], icon: CreditCard, always: false },
  { key: "apps", types: ["mobile_app"], icon: Smartphone, always: true },
  { key: "social", types: ["social_account"], icon: AtSign, always: true },
];

const ev = (chunks: ReactNode) => <Ev>{chunks}</Ev>;

function ChannelRow({ group, icon: Icon, channel }: { group: GroupKey; icon: LucideIcon; channel: Channel | null }) {
  const t = useTranslations("verify.entity");
  const status = useTranslations("status");
  const locale = useLocale();
  const label = channel?.platform ? `${t(`groups.${group}`)} (${channel.platform})` : t(`groups.${group}`);

  if (!channel) {
    return (
      <div className="b-row v-row-top">
        <Icon className="b-icon b-muted" aria-hidden />
        <div className="b-row__main">
          <p className="b-label">{label}</p>
          <p className="b-muted">{t("noneListed")}</p>
        </div>
      </div>
    );
  }

  const isWebsite = group === "website" || group === "payment";
  const isPhone = group === "hotline";
  const checked = formatDate(channel.verified_at, locale);
  // An unverified phone number is never shown, so nobody can call a number Burhan has not checked.
  const hidden = isPhone && channel.is_placeholder;
  const verified = !channel.is_placeholder && Boolean(channel.source_url);

  return (
    <div className="b-row v-row-top">
      <Icon className="b-icon b-muted" aria-hidden />
      <div className="b-row__main">
        <p className="b-label">{label}</p>
        {hidden ? (
          <>
            <p className="b-row__title">{t("notVerified")}</p>
            <p className="b-row__sub">{t("numberHidden")}</p>
          </>
        ) : (
          <p className="b-row__title">
            <Ev>{isWebsite ? displayUrl(channel.display_value) : channel.display_value}</Ev>
          </p>
        )}
        {!channel.is_placeholder && channel.source_url ? (
          <p className="b-source v-source-first">{t.rich("source", { ev, source: displayUrl(channel.source_url) })}</p>
        ) : null}
        {!channel.is_placeholder && checked ? <p className="b-source">{status("labels.checked", { date: checked })}</p> : null}
      </div>
      {channel.is_placeholder ? (
        <span className="v-row-pill">
          <Pill tone="plain">{status("labels.demoPlaceholder")}</Pill>
        </span>
      ) : isWebsite && verified ? (
        <a
          className="b-btn v-tap"
          href={toHref(channel.value)}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={t("openLabel", { host: hostOf(channel.value) })}
        >
          {t("open")}
          <ExternalLink className="b-icon b-icon--dir" aria-hidden />
        </a>
      ) : isPhone && verified ? (
        <a className="b-btn v-tap" href={`tel:${channel.value.replace(/[^\d+]/g, "")}`}>
          <Phone className="b-icon" aria-hidden />
          {t("call")}
        </a>
      ) : null}
    </div>
  );
}

export function EntityScreen({ slug }: { slug: string }) {
  const t = useTranslations("verify");
  const locale = useLocale();
  const channelsId = useId();
  const howId = useId();
  const { data: entity, error, loading, retry } = useEntity(slug);
  const back = { href: "/verify/directory", label: t("back.toDirectory"), deskLabel: t("titles.directory") };
  const notFound = error?.code === "NOT_FOUND" || error?.status === 404;

  return (
    <Screen active="directory" title={t("titles.directory")} back={back} nav busy={loading}>
      {error ? (
        notFound ? (
          <div className="v-single">
            <EmptyState
              title={t("entity.missingTitle")}
              body={t("entity.missingBody")}
              action={
                <Link className="b-btn b-btn--primary v-tap v-empty-action" href="/verify/directory">
                  {t("entity.searchDirectory")}
                </Link>
              }
            />
          </div>
        ) : (
          <div className="v-single">
            <ErrorBanner title={t("directory.errorTitle")} body={t("directory.errorBody")} onRetry={retry} />
          </div>
        )
      ) : (
        <SkeletonReveal
          className="v-col"
          loading={loading || !entity}
          skeleton={
            <div className="v-stack-14">
              <span className="b-skel is-pulsing" style={{ width: "70%", height: 24 }} />
              <span className="b-skel is-pulsing" style={{ width: "46%" }} />
              <SkeletonRows rows={4} pill />
            </div>
          }
        >
          {entity ? (
            <div className="v-cols">
              <div className="v-col">
                <div className="b-card b-tile--peach v-stack-6">
                  <h1 className="b-h1">{locale === "ar" ? entity.name.ar : entity.name.en}</h1>
                  <p className="b-muted" lang={locale === "ar" ? "en" : "ar"}>
                    <bdi>{locale === "ar" ? entity.name.en : entity.name.ar}</bdi>
                  </p>
                  {entity.seal_adopted ? (
                    <div className="b-row-gap v-row-badge">
                      <Pill tone="ok" icon={Stamp}>
                        {t("directory.usesSeal")}
                      </Pill>
                      <Pill tone="plain">{t("entity.simulatedPilot")}</Pill>
                    </div>
                  ) : null}
                </div>

                <section className="v-stack-4" aria-labelledby={channelsId}>
                  <h2 className="b-h2" id={channelsId}>
                    {t("entity.channelsTitle")}
                  </h2>
                  <div className="b-list">
                    {GROUPS.flatMap((group) => {
                      const channels = entity.channels.filter((channel) => group.types.includes(channel.channel_type));
                      if (channels.length === 0) {
                        return group.always
                          ? [<ChannelRow key={group.key} group={group.key} icon={group.icon} channel={null} />]
                          : [];
                      }
                      return channels.map((channel) => (
                        <ChannelRow
                          key={`${group.key}-${channel.channel_type}-${channel.value}`}
                          group={group.key}
                          icon={group.icon}
                          channel={channel}
                        />
                      ));
                    })}
                  </div>
                </section>
              </div>

              <div className="v-col v-col--tight">
                {entity.seal_adopted ? (
                  <section className="b-card v-stack-14" aria-labelledby={howId}>
                    <h2 className="b-h3" id={howId}>
                      {t("entity.howTitle")}
                    </h2>
                    <ol className="v-numlist">
                      <li>{t.rich("entity.how1", { ev })}</li>
                      <li>{t("entity.how2")}</li>
                      <li>{t("entity.how3")}</li>
                    </ol>
                    <Link className="b-btn b-btn--primary b-btn--lg b-btn--block" href="/verify/seal">
                      {t("home.actions.seal")}
                    </Link>
                  </section>
                ) : null}
                <p>
                  <Link className="b-label v-quiet v-quiet--start" href="/verify/report">
                    {t("entity.reportPretender")}
                  </Link>
                </p>
              </div>
            </div>
          ) : null}
        </SkeletonReveal>
      )}
    </Screen>
  );
}
