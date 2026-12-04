"use client";

import {
  createContext,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useSelectedLayoutSegment } from "next/navigation";
import { Eye } from "lucide-react";
import { Ev } from "@/components/shared/evidence";
import { Pill } from "@/components/shared/status";
import { useLive, type ApiError } from "@/lib/client/api";
import type { CaseDetail, TakedownRequest } from "@/lib/contracts";
import { caseHref, hasExposure } from "../bits";
import { cx } from "../format";
import { useT } from "../hooks";
import {
  CaseStatusPill,
  Empty,
  ExposureClock,
  LoadError,
  SeverityPill,
  Skel,
  TabLine,
} from "../ui";
import { useViewer } from "../viewer";

interface CaseContextValue {
  // The id or reference from the URL.
  key: string;
  detail: CaseDetail;
  takedowns: TakedownRequest[];
  refresh: () => void;
  findingSlot: HTMLElement | null;
  actionsSlot: HTMLElement | null;
}

const CaseContext = createContext<CaseContextValue | null>(null);

export function useCase(): CaseContextValue {
  const value = useContext(CaseContext);
  if (!value) throw new Error("useCase must be used inside a case screen.");
  return value;
}

const TABS = [
  { id: "summary", segment: null, path: undefined },
  { id: "signals", segment: "signals", path: "signals" },
  { id: "investigation", segment: "investigation", path: "investigation" },
  { id: "map", segment: "map", path: "map" },
  { id: "evidence", segment: "evidence", path: "evidence" },
  { id: "takedowns", segment: "takedowns", path: "takedowns" },
  { id: "timeline", segment: "timeline", path: "timeline" },
] as const;

// Each tab writes its own finding sentence and actions into the shared case header.
export function CaseHead({ finding, actions }: { finding?: ReactNode; actions?: ReactNode }) {
  const { findingSlot, actionsSlot } = useCase();
  return (
    <>
      {findingSlot && finding ? createPortal(finding, findingSlot) : null}
      {actionsSlot && actions ? createPortal(actions, actionsSlot) : null}
    </>
  );
}

// The small exposure clock that sits in the header of every tab except Summary.
export function MiniClock() {
  const { detail } = useCase();
  const { t } = useT("case");
  if (!hasExposure(detail)) return null;
  const stopped = Boolean(detail.neutralized_at);
  return (
    <span className="b-row-gap">
      <span className="b-label">{t(stopped ? "exposedStopped" : "exposedFor")}</span>
      <ExposureClock
        from={detail.first_live_at}
        until={detail.neutralized_at}
        className={stopped ? "b-mono b-good" : "b-mono b-bad"}
        style={{ fontSize: 18, fontWeight: 500 }}
      />
    </span>
  );
}

export function CaseFrame({ caseKey, children }: { caseKey: string; children: ReactNode }) {
  const { t } = useT("case");
  const common = useT("common").t;
  const { readOnly } = useViewer();
  const segment = useSelectedLayoutSegment();
  const active = TABS.find((tab) => tab.segment === segment)?.id ?? "summary";
  const path = `/api/command/cases/${encodeURIComponent(caseKey)}`;
  const detail = useLive<CaseDetail>(path);
  const takedowns = useLive<{ requests: TakedownRequest[] }>(`${path}/takedowns`);
  const [findingSlot, setFindingSlot] = useState<HTMLElement | null>(null);
  const [actionsSlot, setActionsSlot] = useState<HTMLElement | null>(null);

  const refreshDetail = detail.refresh;
  const refreshTakedowns = takedowns.refresh;
  const value = useMemo<CaseContextValue | null>(
    () =>
      detail.data
        ? {
            key: caseKey,
            detail: detail.data,
            takedowns: takedowns.data?.requests ?? [],
            refresh: () => {
              refreshDetail();
              refreshTakedowns();
            },
            findingSlot,
            actionsSlot,
          }
        : null,
    [caseKey, detail.data, takedowns.data, refreshDetail, refreshTakedowns, findingSlot, actionsSlot],
  );

  const missing = detail.error?.code === "NOT_FOUND";
  const error: ApiError | null = detail.data ? null : detail.error;
  const item = detail.data;
  const counts: Partial<Record<(typeof TABS)[number]["id"], number>> = item
    ? { signals: item.report_count, takedowns: takedowns.data?.requests.length ?? 0 }
    : {};

  return (
    <div className="b-page">
      <nav className="b-crumb c-noprint" aria-label={common("breadcrumb")}>
        <Link href="/command/cases">{t("crumb")}</Link>
        <span aria-hidden="true">/</span>
        <Ev>{item?.ref ?? caseKey}</Ev>
      </nav>

      {missing ? (
        <Empty
          title={t("missingTitle")}
          action={
            <Link className="b-btn" href="/command/cases">
              {t("backToCases")}
            </Link>
          }
        >
          {t("missingBody")}
        </Empty>
      ) : error ? (
        <LoadError title={t("errorTitle")} message={error.message} onRetry={detail.refresh} />
      ) : (
        <>
          <div className="b-titlebar c-noprint">
            <div style={{ minWidth: 0 }}>
              <div className="b-row-gap" style={{ gap: 10 }}>
                {item ? (
                  <>
                    <h1 className="b-h1">{item.title}</h1>
                    <CaseStatusPill status={item.status} />
                    <SeverityPill severity={item.severity} />
                    {readOnly ? (
                      <Pill tone="plain" icon={Eye}>
                        {t("readOnly")}
                      </Pill>
                    ) : null}
                    <span className="b-label">
                      {item.owner_name ? t("owner", { name: item.owner_name }) : common("unassigned")}
                    </span>
                  </>
                ) : (
                  <h1 className="b-h1" aria-busy="true">
                    <Skel width={280} />
                    <span className="c-sr">{t("loading")}</span>
                  </h1>
                )}
              </div>
              <p className="b-muted" style={{ marginTop: 4, minHeight: 20 }} ref={setFindingSlot} />
            </div>
            <div className="b-row-gap c-actions" style={{ gap: 16 }} ref={setActionsSlot} />
          </div>

          <div className="c-noprint">
            <TabLine label={t("tabsLabel")} activeKey={active}>
              {TABS.map((tab) => (
                <Link
                  key={tab.id}
                  href={caseHref(item?.ref ?? caseKey, tab.path)}
                  className={cx("b-tab t-tab", tab.id === active && "is-active")}
                  aria-current={tab.id === active ? "page" : undefined}
                >
                  {t(`tab.${tab.id}`)}
                  {counts[tab.id] !== undefined ? (
                    <span className="b-tab__count">{counts[tab.id]}</span>
                  ) : null}
                </Link>
              ))}
            </TabLine>
          </div>

          {value ? <CaseContext.Provider value={value}>{children}</CaseContext.Provider> : null}
        </>
      )}
    </div>
  );
}
