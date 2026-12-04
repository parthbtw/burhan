import "server-only";
// The investigator in the local demo: a replay of a recorded run.
// No lookup leaves this machine. The events come from data/demo/replays, with the recorded
// timings multiplied by REPLAY_SPEED, and are sent to the browser as Server-Sent Events.
// The run only suggests: it never changes a case and never sends anything.
import { z } from "zod";
import {
  investigationEventSchema,
  type InvestigationEvent,
} from "@/lib/contracts";
import replayFile from "../../../../data/demo/replays/fee-refund-investigation.json";
import type { Viewer } from "./access";
import { extract } from "./analyzer";
import { addCaseEvent } from "./cases";
import { demoConfig } from "./config";
import { notFound } from "./errors";
import { getStore, mutate, nextId, persistSoon } from "./store";
import type { CaseRow, InvestigationRow } from "./types";
import { caseIndicatorRows } from "./views";

const replaySchema = z.object({
  id: z.string(),
  simulated: z.literal(true),
  targets: z.array(z.string()),
  total_ms: z.number(),
  events: z.array(
    z.object({
      at_ms: z.number().nonnegative(),
      event: investigationEventSchema,
    }),
  ),
});
export type ReplayFixture = z.infer<typeof replaySchema>;

const REPLAYS: ReplayFixture[] = [replaySchema.parse(replayFile)];

export function listReplays(): ReplayFixture[] {
  return REPLAYS;
}

function domainOf(target: string): string | null {
  return extract(target).links[0]?.registrable ?? null;
}

export function findReplay(
  target: string,
  caseRow: CaseRow | null,
): ReplayFixture | null {
  const candidates = new Set<string>();
  const direct = domainOf(target);
  if (direct) candidates.add(direct);
  if (caseRow) {
    for (const { indicator, role } of caseIndicatorRows(caseRow.id)) {
      if (role === "primary" && indicator.type === "domain") {
        candidates.add(indicator.value);
      }
    }
  }
  return (
    REPLAYS.find((replay) =>
      replay.targets.some((domain) => candidates.has(domain)),
    ) ?? null
  );
}

// Nodes for indicators Burhan already knows carry their current status and report count.
function withLiveNodes(event: InvestigationEvent): InvestigationEvent {
  if (event.event !== "graph_update") return event;
  const store = getStore();
  return {
    ...event,
    nodes: event.nodes.map((node) => {
      const indicator = store.indicators.find((row) => row.id === node.id);
      if (!indicator) return node;
      return {
        ...node,
        status: indicator.status,
        first_seen_at: indicator.first_seen_at,
        report_count: store.signals.filter(
          (signal) =>
            signal.source === "citizen_report" &&
            signal.indicator_ids.includes(indicator.id),
        ).length,
      };
    }),
  };
}

export function sseChunk(event: InvestigationEvent): string {
  return `event: ${event.event}\ndata: ${JSON.stringify(event)}\n\n`;
}

const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

export interface StartedInvestigation {
  id: string;
  stream: ReadableStream<Uint8Array>;
  // Resolves when the run has finished and the store holds the report.
  finished: Promise<void>;
}

export function startInvestigation(
  input: { target: string; case_id?: string; replay_speed?: number },
  viewer: Viewer,
  now: Date = new Date(),
): StartedInvestigation {
  const store = getStore();
  const caseRow = input.case_id
    ? (store.cases.find(
        (row) => row.id === input.case_id || row.ref === input.case_id,
      ) ?? null)
    : null;
  if (input.case_id && !caseRow) throw notFound("The case");

  const replay = findReplay(input.target, caseRow);
  const speed = input.replay_speed ?? demoConfig.replaySpeed;
  const row: InvestigationRow = {
    id: nextId("inv"),
    case_id: caseRow?.id ?? null,
    target: input.target,
    mode: "replay",
    status: "running",
    report: null,
    replay_source: replay ? `data/demo/replays/${replay.id}.json` : null,
    started_at: now.toISOString(),
    completed_at: null,
    events: [],
    findings_applied_at: null,
  };
  const actor = { role: viewer.role, name: viewer.display_name };
  mutate((draft) => {
    draft.investigations.push(row);
    if (caseRow) {
      addCaseEvent(
        draft,
        caseRow.id,
        actor,
        "investigation",
        `Investigation started for ${input.target} (replayed recording).`,
        now,
      );
    }
  });

  const encoder = new TextEncoder();
  let controller: ReadableStreamDefaultController<Uint8Array> | null = null;
  const pending: InvestigationEvent[] = [];
  const emit = (event: InvestigationEvent) => {
    row.events.push(event);
    // Saved quietly on the database backend, so GET investigations/[id] sees every event so far.
    persistSoon();
    if (!controller) {
      pending.push(event);
      return;
    }
    try {
      controller.enqueue(encoder.encode(sseChunk(event)));
    } catch {
      // The browser went away. The run still finishes, so the report is stored.
      controller = null;
    }
  };

  const run = async () => {
    const script: Array<{ at_ms: number; event: InvestigationEvent }> = replay
      ? replay.events
      : [
          {
            at_ms: 0,
            event: {
              event: "error",
              code: "NO_REPLAY",
              message:
                "No recorded investigation exists for this address, and live lookups are off in the demo.",
              recoverable: false,
            },
          },
          {
            at_ms: 0,
            event: { event: "done", investigation_id: row.id, mode: "replay" },
          },
        ];
    const startedAt = Date.now();
    for (const item of script) {
      const wait = startedAt + item.at_ms * speed - Date.now();
      if (wait > 0) await sleep(wait);
      const event: InvestigationEvent =
        item.event.event === "done"
          ? { ...item.event, investigation_id: row.id }
          : withLiveNodes(item.event);
      if (event.event === "report") row.report = event.report;
      emit(event);
    }
    const finishedAt = new Date();
    mutate((draft) => {
      row.status = replay ? "completed" : "failed";
      row.completed_at = finishedAt.toISOString();
      if (caseRow && row.report) {
        addCaseEvent(
          draft,
          caseRow.id,
          { role: "system", name: "AI Investigator" },
          "investigation",
          `Investigation finished. Suggestion: ${row.report.verdict_suggestion.replace(/_/g, " ")}, ${Math.round(row.report.confidence * 100)}% confidence. An analyst decides what happens next.`,
          finishedAt,
        );
      }
    });
    try {
      (
        controller as ReadableStreamDefaultController<Uint8Array> | null
      )?.close();
    } catch {
      // Already closed by the browser.
    }
    controller = null;
  };

  let finished: Promise<void> = Promise.resolve();
  const stream = new ReadableStream<Uint8Array>({
    start(streamController) {
      controller = streamController;
      streamController.enqueue(
        encoder.encode(": burhan investigation stream\n\n"),
      );
      for (const event of pending.splice(0)) {
        streamController.enqueue(encoder.encode(sseChunk(event)));
      }
    },
    cancel() {
      controller = null;
    },
  });
  finished = run();
  return { id: row.id, stream, finished };
}
