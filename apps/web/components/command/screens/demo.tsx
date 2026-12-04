"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CircleCheck, CircleDashed, Play, RotateCcw, TriangleAlert, type LucideIcon } from "lucide-react";
import { Pill, type Tone } from "@/components/shared/status";
import { apiSend, useLive } from "@/lib/client/api";
import type { CaseSummary } from "@/lib/contracts";
import { PageHead, bySeverity, caseHref, isLive, useAction } from "../bits";
import { clockTime } from "../format";
import { useT, useWhen } from "../hooks";
import { readReplaySpeed, writeReplaySpeed, type ReplaySpeed } from "../investigation";
import { LoadError, Modal, Seg, SkelLines, useToast } from "../ui";

interface Health {
  web: "ok";
  engine: "ok" | "mock" | "unavailable";
  demo_mode: boolean;
  store: { kind: string; cases: number; signals: number; hero_case_reports: number | null; seeded_at: string };
  llm: "template" | "configured";
  engine_info?: { version: string; models: { url: string | null; message: string | null } } | null;
  replay?: { fixtures: number; hero_ready: boolean };
  llm_cache_entries?: number;
}

const HERO_REF = "BRH-2026-0107";
const HERO_SEED_REPORTS = 40;

type Trigger = "new_lookalike" | "report_burst" | "partner_response";
const TRIGGERS: Trigger[] = ["new_lookalike", "report_burst", "partner_response"];

function HealthRow({
  title,
  body,
  tone,
  icon,
  label,
}: {
  title: string;
  body: string;
  tone: Tone;
  icon: LucideIcon;
  label: string;
}) {
  return (
    <div className="b-row">
      <div className="b-row__main">
        <p className="b-row__title">{title}</p>
        <p className="b-row__sub">{body}</p>
      </div>
      <Pill tone={tone} icon={icon}>
        {label}
      </Pill>
    </div>
  );
}

export function DemoScreen({
  resetAction,
}: {
  resetAction: () => Promise<{ ok: boolean; seededAt: string | null }>;
}) {
  const { t, rich } = useT("demo");
  const common = useT("common").t;
  const when = useWhen();
  const toast = useToast();
  const { busy, run } = useAction();
  const health = useLive<Health>("/api/health");
  const cases = useLive<{ cases: CaseSummary[] }>("/api/command/cases");
  const [confirmReset, setConfirmReset] = useState(false);
  const [speed, setSpeed] = useState<ReplaySpeed>("1");

  useEffect(() => {
    // The stored speed is read after mount: localStorage does not exist on the server.
    const frame = window.requestAnimationFrame(() => setSpeed(readReplaySpeed()));
    return () => window.cancelAnimationFrame(frame);
  }, []);

  const hero =
    (cases.data?.cases ?? []).filter(isLive).sort(bySeverity)[0] ??
    (cases.data?.cases ?? []).filter((item) => item.status !== "closed").sort(bySeverity)[0];

  async function reset() {
    const result = await run("reset", resetAction);
    setConfirmReset(false);
    if (!result) return;
    if (!result.ok) {
      toast(t("resetRefused"), "error");
      return;
    }
    health.refresh();
    cases.refresh();
    toast(t("resetDone"));
  }

  async function trigger(type: Trigger) {
    const result = await run(type, () => apiSend<{ message: string }>("/api/demo/trigger", { type }));
    if (result) toast(result.message);
  }

  const steps: Array<{ key: string; href: string; external?: boolean }> = [
    { key: "check", href: "/verify", external: true },
    { key: "campaign", href: "/command/inbox" },
    { key: "investigate", href: hero ? caseHref(hero.ref, "investigation") : "/command/cases" },
    { key: "evidence", href: hero ? caseHref(hero.ref, "evidence") : "/command/cases" },
    { key: "partner", href: hero ? caseHref(hero.ref, "takedowns") : "/command/takedowns" },
    { key: "warning", href: "/command/alerts" },
    { key: "seal", href: "/verify/seal", external: true },
  ];

  return (
    <div className="b-page">
      <PageHead
        title={t("title")}
        finding={t("finding")}
        actions={
          <a className="b-btn b-btn--primary" href="/verify" target="_blank" rel="noopener noreferrer">
            <Play className="b-icon" aria-hidden />
            {t("start")}
          </a>
        }
      />

      <div className="b-grid b-grid--3" style={{ alignItems: "start" }}>
        <div className="b-stack" style={{ gap: 24 }}>
          <div className="b-card b-tile--blush-soft b-stack" style={{ gap: 12 }}>
            <h2 className="b-h2">{t("resetTitle")}</h2>
            <p>{t("resetBody")}</p>
            <p className="b-small">{rich("resetState")}</p>
            <div>
              <button className="b-btn b-btn--danger" type="button" disabled={busy !== null} onClick={() => setConfirmReset(true)}>
                <RotateCcw className="b-icon" aria-hidden />
                {t("resetButton")}
              </button>
            </div>
            <p className="b-small">{t("resetNote")}</p>
          </div>
          <div className="b-card b-tile--lavender-soft b-stack" style={{ gap: 14 }}>
            <h2 className="b-h2">{t("triggersTitle")}</h2>
            {TRIGGERS.map((type) => (
              <div key={type} className="b-stack" style={{ gap: 6, alignItems: "flex-start" }}>
                <button className="b-btn" type="button" disabled={busy !== null} onClick={() => void trigger(type)}>
                  {t(`trigger.${type}.label`)}
                </button>
                <p className="b-small">{rich(`trigger.${type}.body`)}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="b-stack" style={{ gap: 24 }}>
          <div className="b-card b-stack" style={{ gap: 14 }}>
            <h2 className="b-h2">{t("replayTitle")}</h2>
            <div className="b-spread" style={{ alignItems: "flex-start" }}>
              <div>
                <p className="b-field__label" id="replay-label">
                  {t("replayAlways")}
                </p>
                <p className="b-hint">{t("replayHint")}</p>
              </div>
              <button
                className="b-toggle is-on"
                type="button"
                role="switch"
                aria-checked="true"
                aria-disabled="true"
                aria-labelledby="replay-label"
                aria-describedby="replay-locked"
                style={{ cursor: "not-allowed" }}
              />
            </div>
            <p className="b-small" id="replay-locked">
              {t("replayLocked")}
            </p>
            <div className="b-field">
              <span className="b-field__label">{t("speed")}</span>
              <div>
                <Seg
                  label={t("speed")}
                  value={speed}
                  onChange={(next) => {
                    setSpeed(next);
                    writeReplaySpeed(next);
                  }}
                  options={[
                    { id: "0.5", label: "0.5x" },
                    { id: "1", label: "1.0x" },
                    { id: "2", label: "2.0x" },
                  ]}
                />
              </div>
              <span className="b-hint">{t("speedHint")}</span>
            </div>
            <p className="b-small">{t("replayLabelNote")}</p>
          </div>

          <div className="b-card">
            <div className="b-card__head">
              <h2 className="b-h2">{t("healthTitle")}</h2>
              <span className="b-small">
                {when.now > 0 ? t("healthChecked", { time: clockTime(when.now) }) : null}
              </span>
            </div>
            {health.error && !health.data ? (
              <LoadError message={health.error.message} onRetry={health.refresh} />
            ) : health.data ? (
              <div className="b-list">
                <HealthRow title={t("health.web")} body={t("health.webBody")} tone="ok" icon={CircleCheck} label={t("health.ok")} />
                {health.data.engine === "ok" ? (
                  <HealthRow
                    title={t("health.engine")}
                    body={t("health.engineOkBody", {
                      version: health.data.engine_info?.version ?? "",
                      url: health.data.engine_info?.models.url ?? t("health.notLoaded"),
                      message: health.data.engine_info?.models.message ?? t("health.notLoaded"),
                    })}
                    tone={health.data.engine_info?.models.url && health.data.engine_info.models.message ? "ok" : "warn"}
                    icon={health.data.engine_info?.models.url && health.data.engine_info.models.message ? CircleCheck : TriangleAlert}
                    label={t("health.connected")}
                  />
                ) : health.data.engine === "mock" ? (
                  <HealthRow title={t("health.engine")} body={t("health.engineMockBody")} tone="warn" icon={TriangleAlert} label={t("health.mock")} />
                ) : (
                  <HealthRow title={t("health.engine")} body={t("health.engineDownBody")} tone="danger" icon={TriangleAlert} label={t("health.unavailable")} />
                )}
                {health.data.store.kind === "supabase" ? (
                  <HealthRow
                    title={t("health.store")}
                    body={t("health.storeDbBody", { cases: health.data.store.cases, signals: health.data.store.signals })}
                    tone="ok"
                    icon={CircleCheck}
                    label={t("health.database")}
                  />
                ) : (
                  <HealthRow
                    title={t("health.store")}
                    body={t("health.storeBody", { cases: health.data.store.cases, signals: health.data.store.signals })}
                    tone="neutral"
                    icon={CircleDashed}
                    label={t("health.memory")}
                  />
                )}
                <HealthRow
                  title={t("health.seed")}
                  body={t(
                    health.data.store.hero_case_reports === HERO_SEED_REPORTS ? "health.seedOkBody" : "health.seedChangedBody",
                    { ref: HERO_REF, reports: health.data.store.hero_case_reports ?? 0 },
                  )}
                  tone={health.data.store.hero_case_reports === HERO_SEED_REPORTS ? "ok" : "neutral"}
                  icon={health.data.store.hero_case_reports === HERO_SEED_REPORTS ? CircleCheck : CircleDashed}
                  label={t(health.data.store.hero_case_reports === HERO_SEED_REPORTS ? "health.ready" : "health.changed")}
                />
                <HealthRow
                  title={t("health.replay")}
                  body={
                    health.data.replay?.hero_ready
                      ? t("health.replayOkBody", { count: health.data.replay.fixtures })
                      : t("health.replayMissingBody")
                  }
                  tone={health.data.replay?.hero_ready ? "ok" : "danger"}
                  icon={health.data.replay?.hero_ready ? CircleCheck : TriangleAlert}
                  label={t(health.data.replay?.hero_ready ? "health.ready" : "health.missing")}
                />
                <HealthRow
                  title={t("health.llm")}
                  body={t(health.data.llm === "configured" ? "health.llmKeyBody" : "health.llmTemplateBody", {
                    cache: health.data.llm_cache_entries ?? 0,
                  })}
                  tone={health.data.llm === "configured" ? "ok" : "neutral"}
                  icon={health.data.llm === "configured" ? CircleCheck : CircleDashed}
                  label={t(health.data.llm === "configured" ? "health.llmKey" : "health.templates")}
                />
              </div>
            ) : (
              <SkelLines rows={6} />
            )}
            {health.data ? (
              <p className="b-small" style={{ marginTop: 10 }}>
                {t("healthSeeded", { when: when.long(health.data.store.seeded_at) })}
              </p>
            ) : null}
          </div>
        </div>

        <div className="b-card">
          <div className="b-card__head">
            <h2 className="b-h2">{t("pathTitle")}</h2>
            <span className="b-small">{t("pathMeta")}</span>
          </div>
          <ol className="b-steps">
            {steps.map((step, index) => (
              <li key={step.key} className="b-step">
                <span className="b-step__dot" />
                <div className="b-step__body">
                  {step.external ? (
                    <a className="b-step__title" href={step.href} target="_blank" rel="noopener noreferrer">
                      {index + 1}. {t(`path.${step.key}.title`)}
                    </a>
                  ) : (
                    <Link className="b-step__title" href={step.href}>
                      {index + 1}. {t(`path.${step.key}.title`)}
                    </Link>
                  )}
                  <p className="b-step__meta">{rich(`path.${step.key}.body`, { ref: hero?.ref ?? "" })}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </div>

      <Modal
        open={confirmReset}
        onOpenChange={setConfirmReset}
        title={t("resetConfirmTitle")}
        description={t("resetConfirmBody")}
        footer={
          <>
            <button className="b-btn" type="button" onClick={() => setConfirmReset(false)}>
              {common("cancel")}
            </button>
            <button className="b-btn b-btn--danger" type="button" disabled={busy !== null} onClick={() => void reset()}>
              {t("resetButton")}
            </button>
          </>
        }
      />
    </div>
  );
}
