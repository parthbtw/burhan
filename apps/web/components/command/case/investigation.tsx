"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Info, Radar, TriangleAlert } from "lucide-react";
import { Pill } from "@/components/shared/status";
import { apiSend, useLive } from "@/lib/client/api";
import type { CaseDetail, Indicator, InvestigationDetail } from "@/lib/contracts";
import { caseHref, useAction } from "../bits";
import { percent } from "../format";
import { useT, useWhen } from "../hooks";
import {
  PLAN,
  RunCounter,
  RunGraph,
  RunProgress,
  RunSteps,
  RunSuggestion,
  foldRun,
  useInvestigationRun,
} from "../investigation";
import { LoadError, SkelLines, useToast } from "../ui";
import { useViewer } from "../viewer";
import { CaseHead, MiniClock, useCase } from "./frame";

export function InvestigationTab() {
  const { t, rich } = useT("investigation");
  const { detail, key, refresh } = useCase();
  const { isAnalyst } = useViewer();
  const when = useWhen();
  const toast = useToast();
  const { busy, run: act } = useAction();
  const live = useInvestigationRun();
  const [dismissed, setDismissed] = useState(false);

  const storedId = live.state.id ?? detail.latest_investigation_id;
  const stored = useLive<InvestigationDetail>(
    storedId ? `/api/command/investigations/${encodeURIComponent(storedId)}` : null,
  );

  const primary =
    detail.indicators.find((item) => item.role === "primary" && item.type === "domain") ??
    detail.indicators.find((item) => item.role === "primary") ??
    detail.indicators[0];
  const target = stored.data?.target ?? primary?.display_value ?? detail.ref;

  // A run started on this screen is drawn from its stream. Otherwise the stored run is drawn.
  const streaming = live.state.status === "running" || live.state.events.length > 0;
  const events = streaming ? live.state.events : (stored.data?.events ?? null);
  const run = useMemo(() => (events ? foldRun(events) : null), [events]);
  const running = live.state.status === "running";
  const stillRunningElsewhere = !streaming && stored.data?.status === "running";
  const replayed = (run?.mode ?? stored.data?.mode ?? "replay") === "replay";
  const applied = Boolean(stored.data?.findings_applied_at);
  const lastFinding = run?.steps.flatMap((step) => step.findings).pop();

  function start() {
    setDismissed(false);
    void live
      .start({ target: primary?.value ?? target, case_id: detail.id, case_ref: detail.ref }, t("startFailed"))
      .then(() => {
      refresh();
      stored.refresh();
    });
  }

  async function addFindings() {
    const result = await act("findings", () =>
      apiSend<{ case: CaseDetail; added: Indicator[] }>(
        `/api/command/cases/${encodeURIComponent(key)}/findings`,
        storedId ? { investigation_id: storedId } : {},
      ),
    );
    if (!result) return;
    refresh();
    stored.refresh();
    toast(
      result.added.length > 0
        ? t("findingsAdded", { count: result.added.length })
        : t("findingsAlready"),
    );
  }

  let finding;
  if (running && run) {
    finding = lastFinding
      ? t("findingRunningWith", {
          step: Math.max(1, run.steps.length),
          total: Math.max(PLAN.length, run.steps.length),
          text: lastFinding.text,
        })
      : t("findingRunning", {
          step: Math.max(1, run.steps.length),
          total: Math.max(PLAN.length, run.steps.length),
        });
  } else if (run?.report) {
    finding = t("findingDone", {
      verdict: t(`verdict.${run.report.verdict_suggestion}`),
      pct: percent(run.report.confidence),
    });
  } else if (run?.error) {
    finding = t("findingFailed");
  } else {
    finding = t("findingNone");
  }

  const waitingForStored = !streaming && Boolean(storedId) && !stored.data && !stored.error;

  return (
    <>
      <CaseHead finding={finding} actions={<MiniClock />} />
      {stored.error && !streaming ? (
        <LoadError message={stored.error.message} onRetry={stored.refresh} />
      ) : null}
      <div className="b-grid b-grid--main" style={{ alignItems: "start" }}>
        <div className="b-card" style={{ minWidth: 0 }}>
          <div className="b-card__head" style={{ flexWrap: "wrap" }}>
            <div>
              <h2 className="b-h3">{rich(run ? "runTitle" : "readyTitle", { target })}</h2>
              <p className="b-small">
                {stored.data && !running
                  ? t("startedAt", { when: when.long(stored.data.started_at) })
                  : null}{" "}
                {t("stepsAppear")}
              </p>
            </div>
            {run ? (
              <RunCounter run={run} running={running} />
            ) : isAnalyst && !waitingForStored ? (
              <button className="b-btn b-btn--primary" type="button" onClick={start}>
                <Radar className="b-icon" aria-hidden />
                {t("run")}
              </button>
            ) : null}
          </div>

          {live.state.transportError ? (
            <div className="b-banner" role="status" style={{ alignItems: "center", marginBottom: 14 }}>
              <TriangleAlert className="b-icon" style={{ marginTop: 0 }} aria-hidden />
              <p style={{ flex: "1 1 auto", minWidth: 0 }}>
                {stored.data ? t("engineDownStored") : live.state.transportError}
              </p>
              {stored.data ? <Pill tone="plain">{t("replayed")}</Pill> : null}
            </div>
          ) : null}
          {run?.error ? (
            <div className="b-banner" role="status" style={{ marginBottom: 14 }}>
              <TriangleAlert className="b-icon" aria-hidden />
              <p>{run.error.message}</p>
            </div>
          ) : null}
          {stillRunningElsewhere ? (
            <div className="b-banner b-banner--info" role="status" style={{ marginBottom: 14 }}>
              <Info className="b-icon" aria-hidden />
              <p>{t("runningElsewhere")}</p>
            </div>
          ) : null}

          {waitingForStored ? (
            <SkelLines rows={6} />
          ) : run ? (
            <>
              <RunProgress run={run} />
              <RunSteps run={run} running={running} />
            </>
          ) : (
            <ol className="b-steps">
              {PLAN.slice(0, 9).map((tool) => (
                <li key={tool} className="b-step is-pending" style={{ paddingBottom: 12 }}>
                  <span className="b-step__dot" />
                  <div className="b-step__body">
                    <div className="b-spread" style={{ alignItems: "baseline" }}>
                      <p className="b-step__title">{t(`plan.${tool}.title`)}</p>
                      <span className="b-step__meta b-mono" style={{ flex: "none" }}>
                        {tool}
                      </span>
                    </div>
                    <p className="b-step__meta">{t(`plan.${tool}.body`)}</p>
                  </div>
                </li>
              ))}
            </ol>
          )}

          <div
            className="b-row-gap"
            style={{ gap: 12, paddingTop: 14, borderTop: "1px solid var(--b-rule)" }}
          >
            {run && replayed ? <Pill tone="plain">{t("replayed")}</Pill> : null}
            <span className="b-small">{t("lookupsOff")}</span>
            <span className="b-small" style={{ marginInlineStart: "auto" }}>
              {t("onlyReads")}
            </span>
          </div>
        </div>

        <div className="b-stack" style={{ gap: 20, minWidth: 0 }}>
          {run ? (
            <RunGraph
              run={run}
              running={running}
              label={t("networkLabel", { ref: detail.ref })}
            />
          ) : (
            <div className="b-well b-stack" style={{ gap: 8 }}>
              <h2 className="b-h3">{t("limitsTitle")}</h2>
              <p className="b-muted">{t("limitsReads")}</p>
              <p className="b-muted">{t("limitsSuggests")}</p>
              <p className="b-small">{t("limitsNumbers")}</p>
            </div>
          )}

          {run?.report ? <RunSuggestion report={run.report} replayed={replayed} /> : null}

          {isAnalyst && run?.report && !running && !dismissed ? (
            <section className="b-card b-stack" style={{ gap: 12 }} aria-labelledby="run-decision">
              <div>
                <h2 className="b-h3" id="run-decision">
                  {t("decisionTitle")}
                </h2>
                <p className="b-small" style={{ marginTop: 2 }}>
                  {applied
                    ? t("decisionApplied", {
                        when: when.at(stored.data?.findings_applied_at ?? ""),
                      })
                    : t("decisionHint")}
                </p>
              </div>
              {applied ? (
                <>
                  <Link className="b-btn b-btn--primary b-btn--block" href={caseHref(detail.ref, "map")}>
                    {t("openMap")}
                  </Link>
                  <Link className="b-btn b-btn--block" href={caseHref(detail.ref, "evidence")}>
                    {t("openEvidence")}
                  </Link>
                </>
              ) : (
                <>
                  <button
                    className="b-btn b-btn--primary b-btn--block"
                    type="button"
                    disabled={busy !== null || !stored.data || stored.data.status !== "completed"}
                    onClick={() => void addFindings()}
                  >
                    {t("addFindings")}
                  </button>
                  <Link className="b-btn b-btn--block" href={caseHref(detail.ref, "map")}>
                    {t("openMap")}
                  </Link>
                  <button
                    className="b-btn b-btn--ghost b-btn--block"
                    type="button"
                    onClick={() => setDismissed(true)}
                  >
                    {t("dismiss")}
                  </button>
                </>
              )}
            </section>
          ) : null}

          {isAnalyst && run && !running ? (
            <button className="b-btn" type="button" onClick={start} style={{ alignSelf: "flex-start" }}>
              <Radar className="b-icon" aria-hidden />
              {t("runAgain")}
            </button>
          ) : null}

          {run && detail.latest_evidence_pack_id ? (
            <p className="b-small">
              {rich("screenshotNote", {
                link: (chunks) => <Link href={caseHref(detail.ref, "evidence")}>{chunks}</Link>,
              })}
            </p>
          ) : null}
        </div>
      </div>
    </>
  );
}
