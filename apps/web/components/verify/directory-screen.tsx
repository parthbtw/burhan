"use client";

import { useEffect, useId, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ChevronRight, Flag, Search, Stamp, X } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { z } from "zod";
import { Ev } from "@/components/shared/evidence";
import { Pill } from "@/components/shared/status";
import type { directoryEntitySummarySchema } from "@/lib/contracts";
import { displayUrl } from "./format";
import { SkeletonReveal } from "./motion";
import { Screen } from "./screen";
import { EmptyState, ErrorBanner, SkeletonRows } from "./states";
import { useApi } from "./use-api";

type EntitySummary = z.infer<typeof directoryEntitySummarySchema>;
interface SearchResponse {
  entities: EntitySummary[];
}

const SEARCH_DELAY_MS = 250;

function EntityRow({ entity }: { entity: EntitySummary }) {
  const t = useTranslations("verify.directory");
  const locale = useLocale();
  const name = locale === "ar" ? entity.name.ar : entity.name.en;
  const otherName = locale === "ar" ? entity.name.en : entity.name.ar;
  return (
    <Link className="b-row v-row-top" href={`/verify/directory/${encodeURIComponent(entity.slug)}`}>
      <div className="b-row__main">
        <p className="b-row__title">{name}</p>
        {otherName && otherName !== name ? (
          <p className="b-row__sub" lang={locale === "ar" ? "en" : "ar"}>
            <bdi>{otherName}</bdi>
          </p>
        ) : null}
        {entity.seal_adopted ? (
          <p className="v-row-badge">
            <Pill tone="ok" icon={Stamp}>
              {t("usesSeal")}
            </Pill>
          </p>
        ) : null}
      </div>
      {entity.website_url ? (
        <span className="b-row__end v-row-chev">
          <Ev>{displayUrl(entity.website_url)}</Ev>
        </span>
      ) : null}
      <ChevronRight className="b-icon b-icon--dir b-muted v-row-chev" aria-hidden />
    </Link>
  );
}

export function DirectoryScreen() {
  const t = useTranslations("verify");
  const params = useSearchParams();
  const searchId = useId();
  const matchesId = useId();
  const othersId = useId();
  const [query, setQuery] = useState(params.get("q") ?? "");
  const [term, setTerm] = useState(query.trim());

  // Wait for a pause in typing before asking the server.
  useEffect(() => {
    const timer = window.setTimeout(() => setTerm(query.trim()), SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [query]);

  const all = useApi<SearchResponse>("/api/directory");
  const search = useApi<SearchResponse>(term ? `/api/directory?q=${encodeURIComponent(term)}` : null);

  const everyone = all.data?.entities ?? [];
  const matches = term ? (search.data ?? search.previous)?.entities ?? null : null;
  const matchSlugs = new Set((matches ?? []).map((entity) => entity.slug));
  const others = term ? everyone.filter((entity) => !matchSlugs.has(entity.slug)) : everyone;
  const loading = all.loading || (term !== "" && matches === null && search.loading);
  const error = all.error ?? search.error;

  return (
    <Screen active="directory">
      <div className="v-col v-single">
        <div className="v-stack-14">
          <div className="v-stack-4">
            <h1 className="b-h1">{t("titles.directory")}</h1>
            <p className="b-muted">{t("directory.lead")}</p>
          </div>
          <div className="v-search">
            <label className="b-muted v-search__icon" htmlFor={searchId}>
              <Search className="b-icon" aria-hidden />
            </label>
            <input
              className="b-input"
              id={searchId}
              type="text"
              inputMode="search"
              enterKeyHint="search"
              autoComplete="off"
              spellCheck={false}
              aria-label={t("directory.searchLabel")}
              placeholder={t("directory.searchPlaceholder")}
              value={query}
              dir="auto"
              onChange={(event) => setQuery(event.target.value)}
            />
            {query ? (
              <button
                className="b-iconbtn b-muted v-search__clear"
                type="button"
                aria-label={t("directory.clear")}
                onClick={() => {
                  setQuery("");
                  setTerm("");
                }}
              >
                <X className="b-icon" aria-hidden />
              </button>
            ) : null}
          </div>
        </div>

        {error ? (
          <ErrorBanner
            title={t("directory.errorTitle")}
            body={t("directory.errorBody")}
            onRetry={() => {
              all.retry();
              search.retry();
            }}
          />
        ) : (
          <SkeletonReveal
            className="v-col"
            loading={loading}
            skeleton={
              <div className="v-stack-8">
                <span className="b-skel is-pulsing" style={{ width: 132, height: 12 }} />
                <SkeletonRows rows={4} />
              </div>
            }
          >
            {term && matches && matches.length === 0 ? (
              <EmptyState
                title={t("directory.emptyTitle", { query: term })}
                body={t("directory.emptyBody")}
                action={
                  <Link className="b-btn b-btn--primary v-tap v-empty-action" href="/verify/report">
                    <Flag className="b-icon" aria-hidden />
                    {t("directory.reportMessage")}
                  </Link>
                }
              />
            ) : null}

            {term && matches && matches.length > 0 ? (
              <section className="v-stack-2" aria-labelledby={matchesId}>
                <p className="b-label" id={matchesId} role="status">
                  {t("directory.matches", { count: matches.length, n: String(matches.length), query: term })}
                </p>
                <div className="b-list">
                  {matches.map((entity) => (
                    <EntityRow key={entity.slug} entity={entity} />
                  ))}
                </div>
              </section>
            ) : null}

            {others.length > 0 ? (
              <section className="v-stack-2" aria-labelledby={othersId}>
                <p className="b-label" id={othersId}>
                  {term ? t("directory.others") : t("directory.all")}
                </p>
                <div className="b-list">
                  {others.map((entity) => (
                    <EntityRow key={entity.slug} entity={entity} />
                  ))}
                </div>
              </section>
            ) : null}

            {!term && !loading && everyone.length === 0 ? (
              <EmptyState title={t("directory.noneTitle")} body={t("directory.noneBody")} />
            ) : null}

            <p className="b-source">{t("directory.sourceNote")}</p>
          </SkeletonReveal>
        )}
      </div>
    </Screen>
  );
}
