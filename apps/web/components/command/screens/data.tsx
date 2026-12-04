"use client";

import Link from "next/link";
import { CircleCheck, CircleDashed, Download } from "lucide-react";
import { Ev } from "@/components/shared/evidence";
import { Pill } from "@/components/shared/status";
import { useLive } from "@/lib/client/api";
import type { DataSource, KpisResponse, RegistryChannel } from "@/lib/contracts";
import { PageHead } from "../bits";
import { downloadFile, oneDecimal, toCsv } from "../format";
import { useT } from "../hooks";
import { LoadError, Loaded, TableSkeleton } from "../ui";

interface Health {
  engine: "ok" | "mock" | "unavailable";
}

export function DataScreen() {
  const { t, rich } = useT("data");
  const sources = useLive<{ sources: DataSource[] }>("/api/command/data-sources");
  const kpis = useLive<KpisResponse>("/api/command/kpis");
  const registry = useLive<{ channels: RegistryChannel[] }>("/api/command/registry");
  const health = useLive<Health>("/api/health");

  const all = sources.data?.sources ?? [];
  const retrieved = all.filter((row) => row.status === "retrieved").length;
  const verifiedChannels = (registry.data?.channels ?? []).filter((row) => !row.is_placeholder).length;
  const engineLive = health.data?.engine === "ok";
  const columns = [
    t("col.dataset"),
    t("col.portal"),
    t("col.publisher"),
    t("col.updated"),
    t("col.retrieved"),
    t("col.usedFor"),
    t("col.status"),
  ];

  function exportCitations() {
    downloadFile(
      "burhan-data-sources.csv",
      toCsv([
        [...columns.slice(0, 6), t("col.url"), t("col.license"), t("col.status")],
        ...all.map((row) => [
          row.name,
          row.portal,
          row.publisher,
          row.last_updated,
          row.retrieved_at,
          row.used_for,
          row.url,
          row.license_note,
          row.status,
        ]),
      ]),
      "text/csv",
    );
  }

  const models = ["url", "message"] as const;

  return (
    <div className="b-page">
      <PageHead
        title={t("title")}
        finding={t("finding")}
        actions={
          <button className="b-btn b-btn--primary" type="button" onClick={exportCitations} disabled={all.length === 0}>
            <Download className="b-icon" aria-hidden />
            {t("export")}
          </button>
        }
      />

      {sources.error ? (
        <LoadError title={t("errorTitle")} message={sources.error.message} onRetry={sources.refresh} />
      ) : (
        <Loaded ready={Boolean(sources.data)} skeleton={<TableSkeleton columns={columns} rows={3} />}>
          <div className="b-card b-card--flush">
            <div className="b-spread" style={{ padding: "16px 20px 6px", flexWrap: "wrap" }}>
              <h2 className="b-h2">{t("openData")}</h2>
              <span className="b-small">{t("retrievedCount", { retrieved, total: all.length })}</span>
            </div>
            <div className="b-tablewrap">
              <table className="b-table" aria-label={t("tableLabel")}>
                <thead>
                  <tr>
                    {columns.map((column) => (
                      <th key={column} scope="col">
                        {column}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {all.map((row) => {
                    const planned = row.status === "planned";
                    return (
                      <tr key={row.id}>
                        <td>{planned ? <span className="b-muted">{t("notSelected")}</span> : row.name}</td>
                        <td>
                          {row.portal}
                          <div className="b-source">
                            <a href={row.url} target="_blank" rel="noopener noreferrer">
                              <Ev>{row.url.replace(/^https?:\/\//, "")}</Ev>
                            </a>
                          </div>
                        </td>
                        <td>{planned ? <span className="b-muted">{t("toRecord")}</span> : row.publisher}</td>
                        <td>{row.last_updated ?? <span className="b-muted">{t("toRecord")}</span>}</td>
                        <td>{row.retrieved_at ?? <span className="b-muted">{t("notYet")}</span>}</td>
                        <td>{row.used_for}</td>
                        <td>
                          {planned ? (
                            <Pill tone="plain" icon={CircleDashed}>
                              {t("planned")}
                            </Pill>
                          ) : (
                            <Pill tone="ok" icon={CircleCheck}>
                              {t("retrieved")}
                            </Pill>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="b-small" style={{ padding: "10px 20px 14px" }}>
              {rich("tableNote", {
                count: verifiedChannels,
                link: (chunks) => <Link href="/command/registry">{chunks}</Link>,
              })}
            </p>
          </div>
        </Loaded>
      )}

      <div className="b-grid b-grid--2">
        <div className="b-card">
          <div className="b-card__head">
            <h2 className="b-h2">{t("modelsTitle")}</h2>
            <span className="b-small">{t(engineLive ? "modelsEngine" : "modelsNone")}</span>
          </div>
          <div className="b-list">
            {models.map((model) => (
              <div key={model} className="b-row" style={{ alignItems: "flex-start" }}>
                <div className="b-row__main">
                  <p className="b-row__title">{t(`model.${model}.title`)}</p>
                  <p className="b-row__sub">{t(`model.${model}.body`)}</p>
                </div>
                <Pill tone="plain" icon={CircleDashed}>
                  {t(engineLive ? "modelCheck" : "planned")}
                </Pill>
              </div>
            ))}
          </div>
          <p className="b-small" style={{ marginTop: 10 }}>
            {t(engineLive ? "modelsNoteEngine" : "modelsNote")}
          </p>
        </div>
        <div className="b-card">
          <div className="b-card__head">
            <h2 className="b-h2">{t("assumptionsTitle")}</h2>
            <span className="b-small">{t("assumptionsHint")}</span>
          </div>
          <div className="b-list">
            <div className="b-row" style={{ alignItems: "flex-start" }}>
              <div className="b-row__main">
                <p className="b-row__title">
                  {kpis.data
                    ? t("baselines", {
                        tti: oneDecimal(kpis.data.time_to_identify.baseline_median_hours),
                        exposure: oneDecimal(kpis.data.exposure_period.baseline_median_hours),
                      })
                    : t("baselinesLoading")}
                </p>
                <p className="b-row__sub">{kpis.data?.time_to_identify.baseline_note ?? ""}</p>
              </div>
              <Pill>{t("assumption")}</Pill>
            </div>
            <div className="b-row" style={{ alignItems: "flex-start" }}>
              <div className="b-row__main">
                <p className="b-row__title">{t("casesTitle")}</p>
                <p className="b-row__sub">{t("casesBody")}</p>
              </div>
              <Pill>{t("simulatedPill")}</Pill>
            </div>
            <div className="b-row" style={{ alignItems: "flex-start" }}>
              <div className="b-row__main">
                <p className="b-row__title">{t("partnersTitle")}</p>
                <p className="b-row__sub">{t("partnersBody")}</p>
              </div>
              <Pill>{t("simulatedPill")}</Pill>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
