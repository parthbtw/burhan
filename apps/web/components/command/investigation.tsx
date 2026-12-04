"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { OctagonX, Sparkles, TriangleAlert } from "lucide-react";
import {
  investigationEventSchema,
  type GraphEdge,
  type GraphNode,
  type InvestigationEvent,
  type InvestigationReport,
  type Severity,
} from "@/lib/contracts";
import { cx, percent } from "./format";
import { GraphLegend, NetworkGraph } from "./graph";
import { useT } from "./hooks";
import { EvidenceText } from "./text";
import { StepTick, SwapText } from "./ui";

// The core steps the investigator always runs, in order.
export const PLAN = [
  "rdap_lookup",
  "dns_lookup",
  "ip_owner",
  "cert_search",
  "safe_fetch",
  "screenshot",
  "extract_entities",
  "registry_compare",
  "find_related",
  "submit_report",
] as const;

const SPEED_KEY = "burhan_replay_speed";
export type ReplaySpeed = "0.5" | "1" | "2";

// The presenter's replay speed from Demo controls. 2x plays the recording in half the time.
export function readReplaySpeed(): ReplaySpeed {
  try {
    const value = window.localStorage.getItem(SPEED_KEY);
    return value === "0.5" || value === "2" ? value : "1";
  } catch {
    return "1";
  }
}

export function writeReplaySpeed(speed: ReplaySpeed): void {
  try {
    window.localStorage.setItem(SPEED_KEY, speed);
  } catch {
    // Without storage the speed simply stays at the recorded one.
  }
}

const RUNS_KEY = "burhan_recent_runs";
export interface RecentRun {
  id: string;
  target: string;
  caseRef: string | null;
}

// Runs started from this browser, newest first. The API has no list of investigations yet,
// so the "Recent investigations" card remembers the ids here and asks for each one.
export function readRecentRuns(): RecentRun[] {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(RUNS_KEY) ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is RecentRun =>
        typeof item === "object" && item !== null && typeof (item as RecentRun).id === "string",
    );
  } catch {
    return [];
  }
}

function recordRun(run: RecentRun): void {
  try {
    const next = [run, ...readRecentRuns().filter((item) => item.id !== run.id)].slice(0, 5);
    window.localStorage.setItem(RUNS_KEY, JSON.stringify(next));
  } catch {
    // Without storage the list simply stays empty.
  }
}

export interface RunState {
  status: "idle" | "running" | "done" | "failed";
  id: string | null;
  events: InvestigationEvent[];
  // Set when the stream itself could not be opened or broke off.
  transportError: string | null;
}

const IDLE: RunState = { status: "idle", id: null, events: [], transportError: null };

// Starts an investigation and reads its Server-Sent Events as they arrive. The run is a POST,
// so the browser's EventSource cannot be used: the body is read and split on blank lines.
export function useInvestigationRun() {
  const [state, setState] = useState<RunState>(IDLE);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => () => abort.current?.abort(), []);

  const start = useCallback(
    async (input: { target: string; case_id?: string; case_ref?: string }, fallback: string) => {
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setState({ status: "running", id: null, events: [], transportError: null });
    try {
      const response = await fetch("/api/command/investigations", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          target: input.target,
          case_id: input.case_id,
          replay_speed: 1 / Number(readReplaySpeed()),
        }),
        signal: controller.signal,
      });
      if (!response.ok || !response.body) {
        let message = fallback;
        try {
          const body = (await response.json()) as { error?: { message?: string } };
          message = body.error?.message ?? fallback;
        } catch {
          // Keep the fallback message.
        }
        setState({ status: "failed", id: null, events: [], transportError: message });
        return;
      }
      const id = response.headers.get("x-investigation-id");
      if (id) recordRun({ id, target: input.target, caseRef: input.case_ref ?? null });
      setState((current) => ({ ...current, id }));
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const blocks = buffer.split("\n\n");
        buffer = blocks.pop() ?? "";
        const batch: InvestigationEvent[] = [];
        for (const block of blocks) {
          const line = block.split("\n").find((item) => item.startsWith("data: "));
          if (!line) continue;
          try {
            const parsed = investigationEventSchema.safeParse(JSON.parse(line.slice(6)));
            if (parsed.success) batch.push(parsed.data);
          } catch {
            // A broken line is skipped; the stored run still has every event.
          }
        }
        if (batch.length > 0) {
          setState((current) => ({
            ...current,
            events: [...current.events, ...batch],
            status: batch.some((event) => event.event === "done") ? "done" : current.status,
          }));
        }
      }
      setState((current) => (current.status === "running" ? { ...current, status: "done" } : current));
    } catch {
      if (controller.signal.aborted) return;
      setState((current) => ({ ...current, status: "failed", transportError: fallback }));
    }
    },
    [],
  );

  const reset = useCallback(() => {
    abort.current?.abort();
    setState(IDLE);
  }, []);

  return { state, start, reset };
}

export interface StepView {
  no: number;
  tool: string;
  narration: string;
  summary: string | null;
  durationMs: number | null;
  findings: Array<{ text: string; severity: Severity }>;
}

export interface RunView {
  steps: StepView[];
  nodes: GraphNode[];
  edges: GraphEdge[];
  report: InvestigationReport | null;
  error: { code: string; message: string } | null;
  mode: "live" | "replay" | null;
  finished: boolean;
  elapsedMs: number;
}

// Folds the event stream into what the screen shows. The same function draws a live run and
// a stored one.
export function foldRun(events: InvestigationEvent[]): RunView {
  const steps: StepView[] = [];
  const nodes = new Map<string, GraphNode>();
  const edges = new Map<string, GraphEdge>();
  let report: InvestigationReport | null = null;
  let error: RunView["error"] = null;
  let mode: RunView["mode"] = null;
  let finished = false;
  for (const event of events) {
    switch (event.event) {
      case "step_started":
        steps.push({
          no: event.step_no,
          tool: event.tool,
          narration: event.narration_en,
          summary: null,
          durationMs: null,
          findings: [],
        });
        break;
      case "step_completed": {
        const step = steps.find((item) => item.no === event.step_no);
        if (step) {
          step.summary = event.summary_en;
          step.durationMs = event.duration_ms;
        }
        break;
      }
      case "finding": {
        const step = steps[steps.length - 1];
        if (step) step.findings.push({ text: event.text_en, severity: event.severity });
        break;
      }
      case "graph_update":
        for (const node of event.nodes) nodes.set(node.id, node);
        for (const edge of event.edges) edges.set(edge.id, edge);
        break;
      case "report":
        report = event.report;
        break;
      case "error":
        error = { code: event.code, message: event.message };
        break;
      case "done":
        mode = event.mode;
        finished = true;
        break;
    }
  }
  return {
    steps,
    nodes: [...nodes.values()],
    edges: [...edges.values()],
    report,
    error,
    mode,
    finished,
    elapsedMs: steps.reduce((total, step) => total + (step.durationMs ?? 0), 0),
  };
}

const seconds = (durationMs: number) => (durationMs / 1000).toFixed(1);

// The step timeline: started steps tick when they complete, findings sit under the step that
// produced them, and steps that have not started yet wait in grey.
export function RunSteps({ run, running }: { run: RunView; running: boolean }) {
  const { t } = useT("investigation");
  const started = new Set(run.steps.map((step) => step.tool));
  const waiting = running ? PLAN.filter((tool) => !started.has(tool)) : [];
  return (
    <ol className="b-steps">
      {run.steps.map((step) => {
        const done = step.summary !== null;
        const alert = step.findings.some(
          (finding) => finding.severity === "critical" || finding.severity === "high",
        );
        return (
          <li
            key={step.no}
            className={cx("b-step", done ? "is-done" : "is-active", done && alert && "is-alert")}
            aria-current={done ? undefined : "step"}
          >
            <span className="b-step__dot">{done ? <StepTick /> : null}</span>
            <div className="b-step__body">
              <div className="b-spread" style={{ alignItems: "baseline" }}>
                <p className="b-step__title">
                  <EvidenceText text={step.narration} />
                </p>
                <span className="b-step__meta b-mono" style={{ flex: "none" }}>
                  {step.durationMs !== null
                    ? t("toolTime", { tool: step.tool, seconds: seconds(step.durationMs) })
                    : step.tool}
                </span>
              </div>
              <p className="b-step__meta">
                {done ? <EvidenceText text={step.summary ?? ""} /> : <SwapText text={t("running")} />}
              </p>
              {step.findings.map((finding) => {
                const strong = finding.severity === "critical" || finding.severity === "high";
                const Icon = strong ? OctagonX : TriangleAlert;
                return (
                  <div
                    key={finding.text}
                    className={cx("b-banner", strong && "b-banner--danger")}
                    style={{ marginTop: 8, padding: "8px 12px" }}
                  >
                    <Icon className="b-icon" aria-hidden />
                    <span style={strong ? { fontWeight: 500 } : undefined}>
                      <EvidenceText text={finding.text} />
                    </span>
                  </div>
                );
              })}
            </div>
          </li>
        );
      })}
      {waiting.map((tool) => (
        <li key={tool} className="b-step is-pending">
          <span className="b-step__dot" />
          <div className="b-step__body">
            <div className="b-spread" style={{ alignItems: "baseline" }}>
              <p className="b-step__title">{t(`plan.${tool}.title`)}</p>
              <span className="b-step__meta b-mono" style={{ flex: "none" }}>
                {tool}
              </span>
            </div>
          </div>
        </li>
      ))}
    </ol>
  );
}

export function RunProgress({ run }: { run: RunView }) {
  const { t } = useT("investigation");
  const completed = run.steps.filter((step) => step.summary !== null).length;
  const total = Math.max(PLAN.length, run.steps.length);
  return (
    <>
      <div
        className="b-progress"
        role="progressbar"
        aria-label={t("progress")}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={completed}
        style={{ marginBottom: 18 }}
      >
        <div
          className="b-progress__fill"
          style={{ width: `${(completed / total) * 100}%`, transition: "width var(--duration-fast) var(--ease-smooth-out)" }}
        />
      </div>
    </>
  );
}

export function RunCounter({ run, running }: { run: RunView; running: boolean }) {
  const { t } = useT("investigation");
  const total = Math.max(PLAN.length, run.steps.length);
  return (
    <span className="b-small" role="status">
      {running
        ? t("counterRunning", {
            step: Math.min(total, Math.max(1, run.steps.length)),
            total,
            seconds: seconds(run.elapsedMs),
          })
        : t("counterDone", { total: run.steps.length, seconds: seconds(run.elapsedMs) })}
    </span>
  );
}

// The graph beside the timeline: it grows as graph_update events arrive.
export function RunGraph({ run, running, label }: { run: RunView; running: boolean; label: string }) {
  const { t } = useT("investigation");
  return (
    <div className="b-stack" style={{ gap: 10 }}>
      <div className="b-spread">
        <h2 className="b-h3">{t("networkTitle")}</h2>
        <span className="b-small">
          {t(running ? "networkGrowing" : "networkCount", { count: run.nodes.length })}
        </span>
      </div>
      {run.nodes.length === 0 ? (
        <div className="b-graph" style={{ padding: 20 }}>
          <p className="b-muted">{t("networkEmpty")}</p>
        </div>
      ) : (
        <NetworkGraph nodes={run.nodes} edges={run.edges} label={label} mini />
      )}
      <GraphLegend nodes={run.nodes} />
    </div>
  );
}

// The report is a suggestion from the AI investigator. It never shares a card with a decision.
export function RunSuggestion({ report, replayed }: { report: InvestigationReport; replayed: boolean }) {
  const { t } = useT("investigation");
  const actions = report.recommended_actions.map((item) =>
    t.has(`action.${item.action}`) ? t(`action.${item.action}`) : item.action.replace(/_/g, " "),
  );
  return (
    <section className="b-well b-tile--lavender-soft b-stack" style={{ gap: 8 }} aria-labelledby="run-suggestion">
      <div className="b-spread">
        <h2 className="b-h3" id="run-suggestion">
          {t("suggestionTitle")}
        </h2>
        <span className="b-ai">
          <Sparkles className="b-icon" style={{ width: 14, height: 14 }} aria-hidden />
          {t("ai")}
        </span>
      </div>
      <p style={{ fontWeight: 500 }}>
        {t("suggestionHeadline", {
          verdict: t(`verdict.${report.verdict_suggestion}`),
          pct: percent(report.confidence),
        })}
      </p>
      <p>
        <EvidenceText text={report.summary_en} />
      </p>
      <p className="b-small">
        {actions.length > 0 ? t("recommended", { actions: [...new Set(actions)].join(", ") }) : null}{" "}
        {t(replayed ? "suggestionNoteReplay" : "suggestionNote")}
      </p>
    </section>
  );
}
