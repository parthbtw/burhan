"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { ChevronRight, Info, Radar, TriangleAlert } from "lucide-react";
import { Ev } from "@/components/shared/evidence";
import { Pill } from "@/components/shared/status";
import { useLive } from "@/lib/client/api";
import type { InvestigationDetail, LookalikeDomain } from "@/lib/contracts";
import { PageHead, caseHref } from "../bits";
import { DAY, percent } from "../format";
import { useT, useWhen } from "../hooks";
import {
  PLAN,
  RunCounter,
  RunGraph,
  RunProgress,
  RunSteps,
  RunSuggestion,
  foldRun,
  readRecentRuns,
  useInvestigationRun,
  type RecentRun,
} from "../investigation";
import { RiskPill } from "../ui";

function RecentRow({ run }: { run: RecentRun }) {
  const { t, rich } = useT("investigate");
  const verdicts = useT("investigation.verdict").t;
  const when = useWhen();
  const stored = useLive<InvestigationDetail>(
    `/api/command/investigations/${encodeURIComponent(run.id)}`,
  );
  // A demo reset removes old runs; a run that no longer exists is simply left out.
  if (!stored.data) return null;
  const report = stored.data.report;
  const body = (
    <>
      <div className="b-row__main">
        <p className="b-row__title">
          <Ev>{stored.data.target}</Ev>
        </p>
        <p className="b-row__sub">
          {when.long(stored.data.started_at)}.{" "}
          {run.caseRef ? rich("linked", { ref: run.caseRef }) : t("notLinked")}{" "}
          {stored.data.mode === "replay" ? t("replayedShort") : null}
        </p>
      </div>
      {report ? (
        <div className="b-row__end">
          <Pill tone="warn" icon={TriangleAlert}>
            {verdicts(report.verdict_suggestion)}
          </Pill>
          <p style={{ marginTop: 2 }}>{t("confidence", { pct: percent(report.confidence) })}</p>
        </div>
      ) : (
        <div className="b-row__end">{t(`runStatus.${stored.data.status}`)}</div>
      )}
    </>
  );
  return run.caseRef ? (
    <Link className="b-row" href={caseHref(run.caseRef, "investigation")}>
      {body}
      <ChevronRight className="b-icon b-icon--dir b-muted" aria-hidden />
    </Link>
  ) : (
    <div className="b-row">{body}</div>
  );
}

function RecentRuns() {
  const { t } = useT("investigate");
  const [runs, setRuns] = useState<RecentRun[] | null>(null);
  useEffect(() => {
    // Read after mount: localStorage does not exist while the server renders.
    const frame = window.requestAnimationFrame(() => setRuns(readRecentRuns()));
    return () => window.cancelAnimationFrame(frame);
  }, []);
  return (
    <div className="b-card">
      <div className="b-card__head" style={{ marginBottom: 6 }}>
        <h2 className="b-h3">{t("recentTitle")}</h2>
        <span className="b-small">{t("recentScope")}</span>
      </div>
      {runs && runs.length > 0 ? (
        <div className="b-list">
          {runs.map((run) => (
            <RecentRow key={run.id} run={run} />
          ))}
        </div>
      ) : null}
      <p className="b-small" style={{ marginTop: 10 }}>
        {t(runs && runs.length > 0 ? "recentNote" : "recentNone")}
      </p>
    </div>
  );
}

const hostOf = (value: string) =>
  value
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, "")
    .split(/[/?#]/)[0];

export function InvestigateScreen({ initialTarget }: { initialTarget: string }) {
  const { t, rich } = useT("investigate");
  const inv = useT("investigation");
  const when = useWhen();
  const [target, setTarget] = useState(initialTarget);
  const live = useInvestigationRun();
  const lookalikes = useLive<{ lookalikes: LookalikeDomain[] }>("/api/command/lookalikes");

  const host = hostOf(target);
  const watched = lookalikes.data?.lookalikes.find((row) => row.candidate === host);
  const run = useMemo(
    () => (live.state.status === "idle" ? null : foldRun(live.state.events)),
    [live.state],
  );
  const running = live.state.status === "running";
  const replayed = (run?.mode ?? "replay") === "replay";

  function submit(event: FormEvent) {
    event.preventDefault();
    const value = target.trim();
    if (!value || running) return;
    void live.start({ target: value }, inv.t("startFailed"));
  }

  return (
    <div className="b-page">
      <PageHead title={t("title")} finding={t("finding")} />

      <form onSubmit={submit}>
        <div className="b-field">
          <label htmlFor="inv-target">{t("field")}</label>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
            <input
              className="b-input b-mono"
              id="inv-target"
              type="text"
              value={target}
              onChange={(event) => setTarget(event.target.value)}
              placeholder={t("placeholder")}
              autoComplete="off"
              spellCheck={false}
              maxLength={2048}
              style={{ flex: "1 1 320px", width: "auto", minHeight: 48, fontSize: 16, direction: "ltr" }}
            />
            <button className="b-btn b-btn--primary b-btn--lg" type="submit" disabled={!target.trim() || running}>
              <Radar className="b-icon" aria-hidden />
              {inv.t(run && !running ? "runAgain" : "run")}
            </button>
          </div>
          {watched ? (
            <div className="b-row-gap" style={{ gap: 10 }}>
              <RiskPill risk={watched.risk} />
              <span className="b-hint">
                {rich("watchedHint", { official: watched.official_domain })}{" "}
                {watched.first_detected_at && when.now - new Date(watched.first_detected_at).getTime() < DAY
                  ? t("watchedNew")
                  : null}
              </span>
            </div>
          ) : (
            <span className="b-hint">{t("fieldHint")}</span>
          )}
        </div>
      </form>

      <div className="b-banner b-banner--info">
        <Info className="b-icon" aria-hidden />
        <span>{t("lookupsOff")}</span>
      </div>

      {run ? (
        <div className="b-grid b-grid--main" style={{ alignItems: "start" }}>
          <div className="b-card" style={{ minWidth: 0 }}>
            <div className="b-card__head" style={{ flexWrap: "wrap" }}>
              <div>
                <h2 className="b-h3">{inv.rich("runTitle", { target: host || target })}</h2>
                <p className="b-small">{inv.t("stepsAppear")}</p>
              </div>
              <RunCounter run={run} running={running} />
            </div>
            {live.state.transportError ? (
              <div className="b-banner b-banner--danger" role="alert" style={{ marginBottom: 14 }}>
                <TriangleAlert className="b-icon" aria-hidden />
                <p>{live.state.transportError}</p>
              </div>
            ) : null}
            {run.error ? (
              <div className="b-banner" role="status" style={{ marginBottom: 14 }}>
                <TriangleAlert className="b-icon" aria-hidden />
                <p>{run.error.message}</p>
              </div>
            ) : null}
            {run.steps.length > 0 || running ? (
              <>
                <RunProgress run={run} />
                <RunSteps run={run} running={running} />
              </>
            ) : null}
            <div
              className="b-row-gap"
              style={{ gap: 12, paddingTop: 14, borderTop: "1px solid var(--b-rule)" }}
            >
              {replayed && run.steps.length > 0 ? <Pill tone="plain">{inv.t("replayed")}</Pill> : null}
              <span className="b-small">{inv.t("lookupsOff")}</span>
              <span className="b-small" style={{ marginInlineStart: "auto" }}>
                {inv.t("onlyReads")}
              </span>
            </div>
          </div>
          <div className="b-stack" style={{ gap: 20, minWidth: 0 }}>
            <RunGraph run={run} running={running} label={t("networkLabel", { target: host || target })} />
            {run.report ? <RunSuggestion report={run.report} replayed={replayed} /> : null}
            {run.report && !running ? (
              <section className="b-card b-stack" style={{ gap: 12 }}>
                <div>
                  <h2 className="b-h3">{inv.t("decisionTitle")}</h2>
                  <p className="b-small" style={{ marginTop: 2 }}>
                    {t("decisionHint")}
                  </p>
                </div>
                <Link className="b-btn b-btn--primary b-btn--block" href="/command/cases">
                  {t("openCases")}
                </Link>
                <button className="b-btn b-btn--ghost b-btn--block" type="button" onClick={live.reset}>
                  {t("another")}
                </button>
              </section>
            ) : null}
          </div>
        </div>
      ) : (
        <div className="b-grid b-grid--2" style={{ alignItems: "start" }}>
          <div className="b-card">
            <div className="b-card__head">
              <h2 className="b-h3">{t("whatTitle")}</h2>
              <span className="b-small">{t("whatMeta")}</span>
            </div>
            <ol className="b-steps">
              {PLAN.slice(0, 9).map((tool) => (
                <li key={tool} className="b-step is-pending" style={{ paddingBottom: 12 }}>
                  <span className="b-step__dot" />
                  <div className="b-step__body">
                    <div className="b-spread" style={{ alignItems: "baseline" }}>
                      <p className="b-step__title">{inv.t(`plan.${tool}.title`)}</p>
                      <span className="b-step__meta b-mono" style={{ flex: "none" }}>
                        {tool}
                      </span>
                    </div>
                    <p className="b-step__meta">{inv.t(`plan.${tool}.body`)}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
          <div className="b-stack" style={{ gap: 20 }}>
            <RecentRuns />
            <div className="b-well b-stack" style={{ gap: 8 }}>
              <h2 className="b-h3">{inv.t("limitsTitle")}</h2>
              <p className="b-muted">{inv.t("limitsReads")}</p>
              <p className="b-muted">{inv.t("limitsSuggests")}</p>
              <p className="b-small">{inv.t("limitsNumbers")}</p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
