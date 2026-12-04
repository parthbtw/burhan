"use client";

import { useEffect, useRef } from "react";
import cytoscape, { type Core } from "cytoscape";
import type { GraphEdge, GraphNode } from "@/lib/contracts";
import { cx } from "./format";
import { useT } from "./hooks";

// Node families of the Network Map (DESIGN.md section 5): each has its own shape and colour.
export type NodeKind = "domain" | "infra" | "money" | "comms" | "reports";

export function nodeKind(type: string): NodeKind {
  if (type === "domain" || type === "url") return "domain";
  if (type === "iban" || type === "payment_link") return "money";
  if (type === "report_group" || type === "campaign") return "reports";
  if (["phone", "sms_sender", "email", "social_handle", "mobile_app"].includes(type)) return "comms";
  return "infra";
}

// Names of organisations are words; everything else on the map is evidence and is set in mono.
const WORD_TYPES = new Set(["registrar", "hosting_provider", "report_group", "campaign"]);
export const isEvidenceNode = (type: string) => !WORD_TYPES.has(type);

// The design tokens of burhan.css, written out because a canvas cannot read CSS variables.
const INK = "#121214";
const MUTED = "#55565f";
const SURFACE = "#ffffff";
const CONTROL = "#cfccd8";
// Node families, one pastel block each (D-31): border on a soft fill.
const DOMAIN_LINE = "#c03a55";
const DOMAIN_FILL = "#fde3e8";
const INFRA_LINE = "#4a4b57";
const INFRA_FILL = "#ecebf1";
const MONEY_LINE = "#a48420";
const MONEY_FILL = "#f3e8bf";
const COMMS_LINE = "#5b6ad0";
const COMMS_FILL = "#e4e8fd";
const REPORTS_LINE = "#c9a796";
const REPORTS_FILL = "#eedbd1";
const SELECTED_RING = "#bec8f9";

const FADE_MS = 250;

let measureContext: CanvasRenderingContext2D | null = null;
function textWidth(text: string, font: string): number {
  if (!measureContext) measureContext = document.createElement("canvas").getContext("2d");
  if (!measureContext) return text.length * 7;
  measureContext.font = font;
  return measureContext.measureText(text).width;
}

// A stable starting point for a node, so the same case always settles into the same picture.
function seedPosition(id: string, index: number): { x: number; y: number } {
  let hash = 0;
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) % 3600;
  const angle = (hash / 3600) * Math.PI * 2;
  const radius = 140 + (index % 3) * 40;
  return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius };
}

export function NetworkGraph({
  nodes,
  edges,
  label,
  selectedId = null,
  onSelect,
  newIds,
  hiddenIds,
  mini = false,
}: {
  nodes: GraphNode[];
  edges: GraphEdge[];
  label: string;
  selectedId?: string | null;
  onSelect?: (id: string | null) => void;
  newIds?: Set<string>;
  hiddenIds?: Set<string>;
  mini?: boolean;
}) {
  const relation = useT("map.relation").t;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const cyRef = useRef<Core | null>(null);
  const fonts = useRef({ mono: "monospace", sans: "sans-serif" });
  const laidOut = useRef(false);
  const selectRef = useRef(onSelect);

  useEffect(() => {
    selectRef.current = onSelect;
  }, [onSelect]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const computed = getComputedStyle(container);
    fonts.current = {
      mono: computed.getPropertyValue("--b-mono").trim() || "monospace",
      sans: computed.getPropertyValue("--b-sans").trim() || "sans-serif",
    };
    const style = [
      {
        selector: "node",
        style: {
          shape: "round-rectangle",
          "corner-radius": 14,
          width: "data(w)",
          height: "data(h)",
          "background-color": SURFACE,
          "border-width": 1.5,
          "border-color": CONTROL,
          label: "data(label)",
          "text-valign": "center",
          "text-halign": "center",
          "font-size": 12,
          "font-family": fonts.current.sans,
          color: INK,
        },
      },
      { selector: "node[?mono]", style: { "font-family": fonts.current.mono } },
      {
        selector: 'node[kind = "domain"]',
        style: { "border-color": DOMAIN_LINE, "background-color": DOMAIN_FILL },
      },
      {
        selector: 'node[kind = "infra"]',
        style: { "corner-radius": 6, "border-color": INFRA_LINE, "background-color": INFRA_FILL },
      },
      {
        selector: 'node[kind = "money"]',
        style: { "corner-radius": 2, "border-color": MONEY_LINE, "background-color": MONEY_FILL },
      },
      {
        selector: 'node[kind = "comms"]',
        style: { "border-color": COMMS_LINE, "background-color": COMMS_FILL, "border-style": "dashed" },
      },
      {
        selector: 'node[kind = "reports"]',
        style: { "background-color": REPORTS_FILL, "border-color": REPORTS_LINE },
      },
      { selector: "node[?fresh]", style: { "border-width": 2.5 } },
      {
        selector: "node.is-selected",
        style: {
          "underlay-color": SELECTED_RING,
          "underlay-opacity": 1,
          "underlay-padding": 4,
          "underlay-shape": "round-rectangle",
        },
      },
      {
        selector: "edge",
        style: {
          width: 1.5,
          "line-color": CONTROL,
          "curve-style": "bezier",
          label: "data(label)",
          "font-size": 11,
          "font-family": fonts.current.sans,
          color: MUTED,
          "text-background-color": SURFACE,
          "text-background-opacity": 1,
          "text-background-padding": "3px",
        },
      },
    ];
    const cy = cytoscape({
      container,
      elements: [],
      style: style as unknown as cytoscape.CytoscapeOptions["style"],
      minZoom: 0.4,
      maxZoom: 1.6,
      // The page scrolls with the wheel; the map does not capture it.
      userZoomingEnabled: false,
      boxSelectionEnabled: false,
    });
    cy.on("tap", (event) => {
      if (event.target === cy) selectRef.current?.(null);
      else if (event.target.isNode?.()) selectRef.current?.(event.target.id());
    });
    cyRef.current = cy;
    laidOut.current = false;
    const observer = new ResizeObserver(() => {
      cy.resize();
      cy.fit(undefined, 28);
    });
    observer.observe(container);
    return () => {
      observer.disconnect();
      cy.destroy();
      cyRef.current = null;
    };
  }, []);

  useEffect(() => {
    const cy = cyRef.current;
    if (!cy) return;
    const hidden = hiddenIds ?? new Set<string>();
    const shownNodes = nodes.filter((node) => !hidden.has(node.id));
    const nodeIds = new Set(shownNodes.map((node) => node.id));
    const shownEdges = edges.filter((edge) => nodeIds.has(edge.source) && nodeIds.has(edge.target));
    const edgeIds = new Set(shownEdges.map((edge) => edge.id));
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    cy.batch(() => {
      cy.edges().forEach((edge) => {
        if (!edgeIds.has(edge.id())) edge.remove();
      });
      cy.nodes().forEach((node) => {
        if (!nodeIds.has(node.id())) node.remove();
      });
    });

    const added: string[] = [];
    shownNodes.forEach((node, index) => {
      const mono = isEvidenceNode(node.type);
      const family = mono ? fonts.current.mono : fonts.current.sans;
      // Nodes grow a little with the number of citizen reports that mention them.
      const bonus = Math.min(10, Math.round(Math.log2(node.report_count + 1) * 1.6));
      const data = {
        id: node.id,
        label: node.label,
        kind: nodeKind(node.type),
        mono,
        fresh: newIds?.has(node.id) ?? false,
        w: Math.ceil(textWidth(node.label, `12px ${family}`)) + 24 + bonus,
        h: 28 + bonus,
      };
      const existing = cy.getElementById(node.id);
      if (existing.nonempty()) {
        existing.data(data);
        return;
      }
      // A new node starts beside a neighbour that is already on the map.
      const link = shownEdges.find(
        (edge) =>
          (edge.source === node.id && cy.getElementById(edge.target).nonempty()) ||
          (edge.target === node.id && cy.getElementById(edge.source).nonempty()),
      );
      const seed = seedPosition(node.id, index);
      let position = seed;
      if (link) {
        const anchor = cy.getElementById(link.source === node.id ? link.target : link.source).position();
        position = { x: anchor.x + seed.x * 0.5, y: anchor.y + seed.y * 0.5 };
      }
      cy.add({ group: "nodes", data, position });
      added.push(node.id);
    });
    for (const edge of shownEdges) {
      if (cy.getElementById(edge.id).nonempty()) continue;
      cy.add({
        group: "edges",
        data: { id: edge.id, source: edge.source, target: edge.target, label: relation(edge.relation) },
      });
    }

    if (added.length > 0 || !laidOut.current) {
      const first = !laidOut.current;
      laidOut.current = true;
      cy.layout({
        name: "cose",
        randomize: false,
        animate: first || reduceMotion ? false : "end",
        animationDuration: FADE_MS,
        fit: true,
        padding: 28,
        nodeRepulsion: () => 12000,
        idealEdgeLength: () => (mini ? 90 : 120),
        nodeOverlap: 28,
        componentSpacing: 60,
        gravity: 0.35,
        numIter: 1500,
      } as cytoscape.LayoutOptions).run();
      // New nodes fade in: feedback that the map grew, not an entrance for the whole picture.
      if (!first && !reduceMotion) {
        for (const id of added) {
          const node = cy.getElementById(id);
          const width = Number(node.data("w"));
          const height = Number(node.data("h"));
          node.style({ opacity: 0, width: width * 0.96, height: height * 0.96 });
          node.animate(
            { style: { opacity: 1, width, height } },
            { duration: FADE_MS, easing: "ease-out", complete: () => node.removeStyle() },
          );
        }
      }
    } else {
      cy.fit(undefined, 28);
    }
  }, [nodes, edges, hiddenIds, newIds, mini, relation]);

  useEffect(() => {
    const cy = cyRef.current;
    if (!cy) return;
    cy.nodes().removeClass("is-selected");
    if (selectedId) cy.getElementById(selectedId).addClass("is-selected");
  }, [selectedId, nodes, hiddenIds]);

  return (
    <div className="b-graph" role="group" aria-label={label}>
      <div ref={containerRef} className={cx("c-cy", mini && "c-cy--mini")} />
    </div>
  );
}

const LEGEND: Array<{ kind: NodeKind; style: React.CSSProperties }> = [
  { kind: "domain", style: { borderColor: DOMAIN_LINE, background: DOMAIN_FILL } },
  { kind: "infra", style: { borderColor: INFRA_LINE, background: INFRA_FILL, borderRadius: 3 } },
  { kind: "money", style: { borderColor: MONEY_LINE, background: MONEY_FILL, borderRadius: 1 } },
  { kind: "comms", style: { borderColor: COMMS_LINE, background: COMMS_FILL, borderStyle: "dashed" } },
  { kind: "reports", style: { borderColor: REPORTS_LINE, background: REPORTS_FILL } },
];

// The legend is always visible beside a map. It lists only the families that are on the map,
// unless all is set.
export function GraphLegend({
  nodes,
  all = false,
  showNew = false,
}: {
  nodes: GraphNode[];
  all?: boolean;
  showNew?: boolean;
}) {
  const { t } = useT("map.legend");
  const present = new Set(nodes.map((node) => nodeKind(node.type)));
  return (
    <div className="b-legend" aria-label={t("label")}>
      {LEGEND.filter((item) => all || present.has(item.kind)).map((item) => (
        <span key={item.kind} className="b-legend__key">
          <span className="b-swatch" style={item.style} />
          {t(item.kind)}
        </span>
      ))}
      {showNew ? (
        <span className="b-legend__key">
          <span className="b-swatch" style={{ borderColor: DOMAIN_LINE, borderWidth: 2.5 }} />
          {t("fresh")}
        </span>
      ) : null}
    </div>
  );
}
