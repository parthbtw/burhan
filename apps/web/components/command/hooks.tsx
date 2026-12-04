"use client";

import { useCallback, useMemo, useSyncExternalStore, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Ev } from "@/components/shared/evidence";
import { clockTime, hoursMinutes, longStamp, sameDay, shortStamp } from "./format";

// One shared ticker for every clock on the page. Components subscribe with the precision they
// need, so a screen that only shows minutes does not re-render every second.
let current = Date.now();
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;

function subscribe(listener: () => void) {
  listeners.add(listener);
  current = Date.now();
  if (!timer) {
    timer = setInterval(() => {
      current = Date.now();
      for (const notify of listeners) notify();
    }, 1000);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && timer) {
      clearInterval(timer);
      timer = null;
    }
  };
}

// The current time, rounded down to stepMs. Zero while the server renders.
export function useNow(stepMs = 1000): number {
  const snapshot = useCallback(() => Math.floor(current / stepMs) * stepMs, [stepMs]);
  return useSyncExternalStore(subscribe, snapshot, () => 0);
}

type RichValues = Record<string, string | number | ((chunks: ReactNode) => ReactNode)>;

// Command strings live under the "command" namespace. rich() knows the tags the copy uses:
// <ev> wraps evidence (always mono, always left-to-right), <b> a medium-weight phrase,
// <good> and <bad> a coloured figure.
export function useT(section?: string) {
  const t = useTranslations(section ? `command.${section}` : "command");
  const rich = useCallback(
    (key: string, values?: RichValues) =>
      t.rich(key, {
        ev: (chunks) => <Ev>{chunks}</Ev>,
        b: (chunks) => <span style={{ fontWeight: 500 }}>{chunks}</span>,
        good: (chunks) => <span className="b-good">{chunks}</span>,
        bad: (chunks) => <span className="b-bad">{chunks}</span>,
        small: (chunks) => <span className="b-small">{chunks}</span>,
        ...values,
      }),
    [t],
  );
  return useMemo(() => ({ t, rich }), [t, rich]);
}

// Time phrases that depend on "now": "Today 14:05", "9 Nov, 21:15", "3 h 57 min".
export function useWhen() {
  const t = useTranslations("command.time");
  const now = useNow(30_000);
  return useMemo(() => {
    const today = (iso: string | number) => now > 0 && sameDay(iso, now);
    return {
      now,
      // "14:31" today, otherwise "9 Nov, 21:15"
      short: (iso: string | number) => (today(iso) ? clockTime(iso) : shortStamp(iso)),
      // "Today 14:05", otherwise "8 Nov 2026, 03:12"
      long: (iso: string | number) =>
        today(iso) ? t("today", { time: clockTime(iso) }) : longStamp(iso),
      // "today at 14:05", otherwise "on 8 Nov at 03:12"
      at: (iso: string | number) =>
        today(iso)
          ? t("todayAt", { time: clockTime(iso) })
          : t("onAt", { date: shortStamp(iso).split(",")[0], time: clockTime(iso) }),
      // "3 h 57 min" or "12 min"
      span: (durationMs: number) => {
        const { hours, minutes } = hoursMinutes(durationMs);
        return hours > 0 ? t("hoursMinutes", { hours, minutes }) : t("minutes", { minutes });
      },
    };
  }, [now, t]);
}
