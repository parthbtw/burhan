"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Send } from "lucide-react";
import { Ev } from "@/components/shared/evidence";
import { apiSend, useLive } from "@/lib/client/api";
import type { GraphNode, GraphResponse, InvestigationDetail, TakedownRequest } from "@/lib/contracts";
import { caseHref, useAction } from "../bits";
import { fullStamp, shortStamp } from "../format";
import { GraphLegend, NetworkGraph, isEvidenceNode, nodeKind } from "../graph";
import { useT, useWhen } from "../hooks";
import { Empty, IndicatorStatusPill, LoadError, Loaded, SkelLines } from "../ui";
import { useViewer } from "../viewer";
import { CaseHead, useCase } from "./frame";

function NodeLabel({ node }: { node: GraphNode }) {
  return isEvidenceNode(node.type) ? <Ev>{node.label}</Ev> : <>{node.label}</>;
}

export function MapTab() {
  const { t } = useT("map");
  const typeLabel = useT("case.indicators.type").t;
  const { detail, key, refresh } = useCase();
  const { isAnalyst } = useViewer();
  const when = useWhen();
  const router = useRouter();
  const { busy, run } = useAction();
  const base = `/api/command/cases/${encodeURIComponent(key)}`;
  const graph = useLive<GraphResponse>(`${base}/graph`);
  const investigation = useLive<InvestigationDetail>(
    detail.latest_investigation_id
      ? `/api/command/investigations/${encodeURIComponent(detail.latest_investigation_id)}`
      : null,
  );
  // undefined: nothing chosen yet, so the primary indicator is shown. null: deliberately cleared.
  const [picked, setPicked] = useState<string | null | undefined>(undefined);
  const [slider, setSlider] = useState(100);

  const nodes = useMemo(() => graph.data?.nodes ?? [], [graph.data]);
  const edges = useMemo(() => graph.data?.edges ?? [], [graph.data]);
  const primaryIds = useMemo(
    () => new Set(detail.indicators.filter((item) => item.role === "primary").map((item) => item.id)),
    [detail.indicators],
  );

  // Nodes the investigation contributed: its report names them, and they are not the case's own.
  const freshIds = useMemo(() => {
    const ids = new Set<string>();
    const present = new Set(nodes.map((node) => node.id));
    for (const found of investigation.data?.report?.indicators ?? []) {
      const id = `${found.type}:${found.value}`;
      if (present.has(id) && !primaryIds.has(id)) ids.add(id);
    }
    return ids;
  }, [investigation.data, nodes, primaryIds]);

  const times = nodes.flatMap((node) => (node.first_seen_at ? [new Date(node.first_seen_at).getTime()] : []));
  const earliest = times.length > 0 ? Math.min(...times) : 0;
  const now = when.now;
  const cutoff = slider >= 100 || now === 0 ? Number.POSITIVE_INFINITY : earliest + ((now - earliest) * slider) / 100;
  const hiddenIds = useMemo(() => {
    const ids = new Set<string>();
    if (cutoff === Number.POSITIVE_INFINITY) return ids;
    for (const node of nodes) {
      if (node.first_seen_at && new Date(node.first_seen_at).getTime() > cutoff) ids.add(node.id);
    }
    return ids;
  }, [nodes, cutoff]);
  const visibleCount = nodes.length - hiddenIds.size;
  const visibleLinks = edges.filter((edge) => !hiddenIds.has(edge.source) && !hiddenIds.has(edge.target)).length;

  const defaultId = nodes.find((node) => primaryIds.has(node.id))?.id ?? null;
  const selectedId = picked === undefined ? defaultId : picked;
  const selected = selectedId && !hiddenIds.has(selectedId) ? nodes.find((node) => node.id === selectedId) : undefined;
  const selectedIndicator = selected ? detail.indicators.find((item) => item.id === selected.id) : undefined;
  const connections = selected
    ? edges
        .filter((edge) => edge.source === selected.id || edge.target === selected.id)
        .flatMap((edge) => {
          const other = nodes.find((node) => node.id === (edge.source === selected.id ? edge.target : edge.source));
          return other ? [{ id: edge.id, relation: edge.relation, outgoing: edge.source === selected.id, other }] : [];
        })
    : [];
  const fresh = nodes.filter((node) => freshIds.has(node.id));
  const freshDomains = fresh.filter((node) => nodeKind(node.type) === "domain").length;

  async function takeDown() {
    const result = await run("draft", () => apiSend<{ requests: TakedownRequest[] }>(`${base}/takedowns`));
    if (!result) return;
    refresh();
    router.push(caseHref(detail.ref, "takedowns"));
  }

  const finding = !graph.data
    ? null
    : fresh.length > 0
      ? t("findingFresh", { nodes: nodes.length, links: edges.length, domains: freshDomains })
      : detail.latest_investigation_id
        ? t("findingPending", { nodes: nodes.length })
        : t("findingReports", { nodes: nodes.length });

  return (
    <>
      <CaseHead
        finding={finding}
        actions={
          isAnalyst ? (
            <button className="b-btn b-btn--primary" type="button" disabled={busy !== null} onClick={() => void takeDown()}>
              <Send className="b-icon" aria-hidden />
              {t("takeDown")}
            </button>
          ) : null
        }
      />
      {graph.error ? (
        <LoadError title={t("errorTitle")} message={graph.error.message} onRetry={graph.refresh} />
      ) : (
        <Loaded
          ready={Boolean(graph.data)}
          skeleton={
            <div className="b-card">
              <SkelLines rows={6} />
            </div>
          }
        >
          {nodes.length === 0 ? (
            <Empty title={t("emptyTitle")}>{t("emptyBody")}</Empty>
          ) : (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 24, alignItems: "flex-start" }}>
              <div className="b-stack" style={{ flex: "5 1 660px", minWidth: 0, gap: 12 }}>
                <div className="b-spread" style={{ flexWrap: "wrap" }}>
                  <GraphLegend nodes={nodes} all showNew={fresh.length > 0} />
                  <span className="b-small">{t("counts", { nodes: visibleCount, links: visibleLinks })}</span>
                </div>
                <NetworkGraph
                  nodes={nodes}
                  edges={edges}
                  label={t("graphLabel", { ref: detail.ref })}
                  selectedId={selected?.id ?? null}
                  onSelect={setPicked}
                  newIds={freshIds}
                  hiddenIds={hiddenIds}
                />
                <div className="b-card" style={{ padding: "14px 20px" }}>
                  <div className="b-spread" style={{ flexWrap: "wrap" }}>
                    <label htmlFor="map-time" style={{ fontSize: 13, fontWeight: 500 }}>
                      {t("slider")}
                    </label>
                    <span className="b-small">
                      {slider >= 100 || now === 0
                        ? t("sliderNow", { stamp: now > 0 ? fullStamp(now) : "", count: nodes.length })
                        : t("sliderAt", { stamp: fullStamp(cutoff), shown: visibleCount, total: nodes.length })}
                    </span>
                  </div>
                  <input
                    id="map-time"
                    className="c-range"
                    type="range"
                    min={0}
                    max={100}
                    value={slider}
                    onChange={(event) => setSlider(Number(event.target.value))}
                  />
                  <div className="b-spread b-small">
                    <span>{earliest > 0 ? t("sliderStart", { stamp: shortStamp(earliest) }) : null}</span>
                    {detail.first_live_at ? (
                      <span className="c-hide-phone">
                        {t("sliderLive", { stamp: shortStamp(detail.first_live_at) })}
                      </span>
                    ) : null}
                    <span>{t("sliderEnd")}</span>
                  </div>
                </div>
              </div>

              <aside className="b-stack" aria-label={t("selectedLabel")} style={{ flex: "1 1 250px", minWidth: 0, gap: 20 }}>
                <div className="b-card b-stack" style={{ gap: 12 }}>
                  <div className="b-field">
                    <label htmlFor="map-node">{t("choose")}</label>
                    <select
                      className="b-select"
                      id="map-node"
                      value={selected?.id ?? ""}
                      onChange={(event) => setPicked(event.target.value || null)}
                    >
                      <option value="">{t("chooseNone")}</option>
                      {nodes
                        .filter((node) => !hiddenIds.has(node.id))
                        .map((node) => (
                          <option key={node.id} value={node.id}>
                            {node.label}
                          </option>
                        ))}
                    </select>
                  </div>
                  {selected ? (
                    <>
                      <div>
                        <p className="b-small">{t("selected")}</p>
                        <h2 className="b-h3" style={{ marginTop: 2 }}>
                          <NodeLabel node={selected} />
                        </h2>
                      </div>
                      {selected.status ? (
                        <div>
                          <IndicatorStatusPill status={selected.status} />
                        </div>
                      ) : null}
                      <dl style={{ margin: 0, display: "flex", flexDirection: "column", gap: 10 }}>
                        <div>
                          <dt className="b-small">{t("type")}</dt>
                          <dd style={{ margin: 0 }}>
                            {selected.type === "report_group" || selected.type === "campaign"
                              ? t("typeReports")
                              : selectedIndicator?.role === "primary"
                                ? t("typePrimary", { type: typeLabel(selected.type) })
                                : typeLabel(selected.type)}
                            {freshIds.has(selected.id) ? ` ${t("typeFresh")}` : ""}
                          </dd>
                        </div>
                        {selected.first_seen_at ? (
                          <div>
                            <dt className="b-small">{t("firstSeen")}</dt>
                            <dd style={{ margin: 0 }}>{when.long(selected.first_seen_at)}</dd>
                          </div>
                        ) : null}
                        {selected.report_count > 0 ? (
                          <div>
                            <dt className="b-small">{t("reports")}</dt>
                            <dd style={{ margin: 0 }}>{t("reportsCount", { count: selected.report_count })}</dd>
                          </div>
                        ) : null}
                        {connections.map((link) => (
                          <div key={link.id}>
                            <dt className="b-small">
                              {t(link.outgoing ? `out.${link.relation}` : `in.${link.relation}`)}
                            </dt>
                            <dd style={{ margin: 0 }}>
                              <NodeLabel node={link.other} />
                            </dd>
                          </div>
                        ))}
                      </dl>
                      <Link className="b-btn b-btn--block" href={caseHref(detail.ref, "evidence")}>
                        {t("openEvidence")}
                      </Link>
                    </>
                  ) : (
                    <p className="b-muted">{t("noneSelected")}</p>
                  )}
                </div>

                <div className="b-card">
                  <h2 className="b-h3">{t("freshTitle")}</h2>
                  {fresh.length === 0 ? (
                    <p className="b-muted" style={{ marginTop: 6 }}>
                      {t(detail.latest_investigation_id ? "freshPending" : "freshNone")}{" "}
                      <Link href={caseHref(detail.ref, "investigation")}>{t("openInvestigation")}</Link>
                    </p>
                  ) : (
                    <div className="b-list" style={{ marginTop: 6 }}>
                      {fresh.map((node) => (
                        <div key={node.id} className="b-row" style={{ minHeight: 44, padding: "8px 0", flexWrap: "wrap" }}>
                          <div className="b-row__main">
                            <p className="b-row__title">
                              <NodeLabel node={node} />
                            </p>
                            <p className="b-row__sub">{typeLabel(node.type)}</p>
                          </div>
                          {node.status ? <IndicatorStatusPill status={node.status} /> : null}
                        </div>
                      ))}
                    </div>
                  )}
                  <p className="b-small" style={{ marginTop: 10 }}>
                    {t("takeDownNote")}
                  </p>
                </div>
              </aside>
            </div>
          )}
        </Loaded>
      )}
    </>
  );
}
