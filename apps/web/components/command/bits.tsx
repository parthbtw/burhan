"use client";

import { useCallback, useState, type ReactNode } from "react";
import { ApiError } from "@/lib/client/api";
import type { CaseSummary } from "@/lib/contracts";
import { useT } from "./hooks";
import { ExposureClock, useToast } from "./ui";

export const caseHref = (ref: string, tab?: string) =>
  `/command/cases/${encodeURIComponent(ref)}${tab ? `/${tab}` : ""}`;

const SEVERITY_RANK: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3 };
export const bySeverity = (a: { severity: string }, b: { severity: string }) =>
  (SEVERITY_RANK[a.severity] ?? 9) - (SEVERITY_RANK[b.severity] ?? 9);

// The exposure clock runs only for a case a person has verified, with a channel that was seen live.
export const hasExposure = (
  item: Pick<CaseSummary, "identified_at" | "first_live_at">,
): item is { identified_at: string; first_live_at: string } =>
  Boolean(item.identified_at && item.first_live_at);

export const isLive = (item: CaseSummary) =>
  hasExposure(item) && !item.neutralized_at && item.status !== "closed";

// Every Command screen opens with one h1 and one finding sentence (DESIGN.md section 5).
export function PageHead({
  title,
  finding,
  actions,
}: {
  title: ReactNode;
  finding?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="b-titlebar">
      <div style={{ minWidth: 0 }}>
        <h1 className="b-h1">{title}</h1>
        {finding ? <p className="b-muted">{finding}</p> : null}
      </div>
      {actions ? <div className="b-row-gap c-actions">{actions}</div> : null}
    </div>
  );
}

// Exposure as shown in a table cell: the running clock in red, the stopped one in green.
export function ExposureCell({ item, sub }: { item: CaseSummary; sub?: boolean }) {
  const { t } = useT("common");
  if (!hasExposure(item)) return <span className="b-small">{t("notConfirmed")}</span>;
  const stopped = Boolean(item.neutralized_at);
  return (
    <>
      <ExposureClock
        from={item.first_live_at}
        until={item.neutralized_at}
        className={stopped ? "b-mono b-good" : "b-mono b-bad"}
        style={{ fontWeight: 500 }}
      />{" "}
      {sub ? null : <span className="b-small">{t(stopped ? "stopped" : "live")}</span>}
    </>
  );
}

// Runs a change against the API, tracks which button is busy, and reports failures in a toast.
export function useAction() {
  const toast = useToast();
  const { t } = useT("common");
  const [busy, setBusy] = useState<string | null>(null);
  const run = useCallback(
    async <T,>(key: string, action: () => Promise<T>): Promise<T | null> => {
      setBusy(key);
      try {
        return await action();
      } catch (caught) {
        toast(caught instanceof ApiError ? caught.message : t("failed"), "error");
        return null;
      } finally {
        setBusy(null);
      }
    },
    [toast, t],
  );
  return { busy, run };
}
