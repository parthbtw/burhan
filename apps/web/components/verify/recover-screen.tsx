"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Check } from "lucide-react";
import { useTranslations } from "next-intl";
import { Ev } from "@/components/shared/evidence";
import { Pill } from "@/components/shared/status";
import { ECRIME_SERVICE, RECOVERY_HOTLINES } from "@/lib/demo/fixtures/hotlines";
import { CheckRow, SegTabs } from "./motion";
import { Screen } from "./screen";
import { storageKeys, useStoredJson } from "./storage";

type Tab = "clicked" | "paid";

const STEPS: Record<Tab, string[]> = {
  clicked: ["noDetails", "closePage", "password", "uaePass"],
  paid: ["bank", "record", "police", "keep"],
};

// Police numbers and the eCrime link come from lib/demo/fixtures/hotlines.ts (task T1.02). Only numbers
// verified on an official page (source URL and date) can be tapped to call; the rest stay "Demo placeholder".
function sourceHost(url: string): string {
  return url.replace(/^https?:\/\//, "").split("/")[0];
}

export function RecoverScreen() {
  const t = useTranslations("verify");
  const status = useTranslations("status");
  const params = useSearchParams();
  const checkId = params.get("check");
  const panelId = useId();
  const stepsId = useId();
  const reportId = useId();
  const [tab, setTab] = useState<Tab>(params.get("tab") === "clicked" ? "clicked" : "paid");
  const [done, setDone] = useState<Record<Tab, string[]>>({ clicked: [], paid: [] });
  const reported = useStoredJson<boolean>(storageKeys.reported).status === "found";

  const steps = STEPS[tab];
  const checked = done[tab];
  const total = steps.length + 1;
  const count = checked.length + (reported ? 1 : 0);

  function toggle(step: string, next: boolean) {
    setDone((current) => ({
      ...current,
      [tab]: next ? [...current[tab], step] : current[tab].filter((value) => value !== step),
    }));
  }

  return (
    <Screen
      active="check"
      title={t("titles.recover")}
      heading
      back={
        checkId
          ? { href: `/verify/result/${encodeURIComponent(checkId)}`, label: t("back.toResult") }
          : { href: "/verify", label: t("back.toHome") }
      }
    >
      <div className="v-cols">
        <div className="v-col v-col--tight">
          <SegTabs
            label={t("recover.tabsLabel")}
            panelId={panelId}
            value={tab}
            onChange={setTab}
            tabs={[
              { id: "clicked", label: t("recover.tab.clicked") },
              { id: "paid", label: t("recover.tab.paid") },
            ]}
          />

          <p>{t("recover.intro")}</p>

          <section className="v-stack-4" id={panelId} role="tabpanel" aria-labelledby={stepsId}>
            <div className="b-spread">
              <h2 className="b-h2" id={stepsId}>
                {t("recover.stepsTitle")}
              </h2>
              <span className="b-label" role="status">
                {t("recover.progress", { done: String(count), total: String(total) })}
              </span>
            </div>
            <ul className="v-plainlist">
              {steps.map((step) => (
                <CheckRow
                  key={`${tab}-${step}`}
                  as="li"
                  checked={checked.includes(step)}
                  onChange={(next) => toggle(step, next)}
                  label={t(`recover.steps.${step}.title`)}
                >
                  <div className="b-row__main">
                    <p className="b-row__title">{t(`recover.steps.${step}.title`)}</p>
                    {step === "police" ? (
                      <>
                        <p className="b-row__sub">
                          <a href={ECRIME_SERVICE.url} target="_blank" rel="noopener noreferrer">
                            {t("recover.steps.police.online")}
                          </a>{" "}
                          {t("recover.steps.police.emergency")}
                        </p>
                        <ul className="b-well b-list v-numbers" aria-label={t("recover.numbersLabel")}>
                          {RECOVERY_HOTLINES.map((entry) => (
                            <li className="b-row" key={entry.key}>
                              <div className="b-spread">
                                <span className="b-row__title">{t(`recover.numbers.${entry.key}`)}</span>
                                {entry.source_url && entry.verified_at ? (
                                  <a href={`tel:${entry.number}`}>
                                    <Ev>{entry.number}</Ev>
                                  </a>
                                ) : (
                                  <Ev>{entry.number}</Ev>
                                )}
                              </div>
                              <div className="b-row-gap">
                                {entry.source_url && entry.verified_at ? (
                                  <span className="b-source">
                                    {status("labels.source")}:{" "}
                                    <a href={entry.source_url} target="_blank" rel="noopener noreferrer">
                                      <Ev>{sourceHost(entry.source_url)}</Ev>
                                    </a>
                                    , {status("labels.checked", { date: entry.verified_at })}
                                  </span>
                                ) : (
                                  <>
                                    <Pill tone="plain">{status("labels.demoPlaceholder")}</Pill>
                                    <span className="b-source">{t("recover.sourcePending")}</span>
                                  </>
                                )}
                              </div>
                            </li>
                          ))}
                        </ul>
                        <p className="b-small v-numbers-note">{t("recover.tapToCall")}</p>
                      </>
                    ) : (
                      <p className="b-row__sub">{t(`recover.steps.${step}.body`)}</p>
                    )}
                    {step === "uaePass" ? (
                      <p>
                        <Link className="v-quiet v-quiet--start" href="/verify/directory?q=UAE%20Pass">
                          {t("recover.steps.uaePass.link")}
                        </Link>
                      </p>
                    ) : null}
                  </div>
                </CheckRow>
              ))}
            </ul>
          </section>
        </div>

        <section className="b-card b-tile--lavender-soft v-stack-12" aria-labelledby={reportId}>
          <div>
            <h2 className="b-h3" id={reportId}>
              {t("recover.reportTitle")}
            </h2>
            <p className="b-label">{t("report.helps")}</p>
          </div>
          {reported ? (
            <p className="b-row-gap b-good" role="status">
              <Check className="b-icon" aria-hidden />
              {t("recover.reported")}
            </p>
          ) : (
            <Link
              className="b-btn b-btn--primary b-btn--lg b-btn--block"
              href={checkId ? `/verify/report?check=${encodeURIComponent(checkId)}` : "/verify/report"}
            >
              {t("result.report")}
            </Link>
          )}
        </section>
      </div>
    </Screen>
  );
}
