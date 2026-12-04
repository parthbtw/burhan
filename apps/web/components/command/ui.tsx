"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { Dialog } from "@base-ui/react/dialog";
import {
  Check,
  CircleCheck,
  CircleDashed,
  CircleHelp,
  Clock,
  Copy,
  Eye,
  FileText,
  OctagonX,
  RefreshCw,
  Send,
  ShieldCheck,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import {
  Pill,
  caseStatusTone,
  indicatorStatusTone,
  lookalikeRiskTone,
  severityTone,
  takedownStatusTone,
  type Tone,
} from "@/components/shared/status";
import type { Severity } from "@/lib/contracts";
import { cx, hms } from "./format";
import { useNow, useT } from "./hooks";

// React wiring for the transitions.dev snippets in motion.css. The CSS is the published snippet;
// these components only set the documented classes and attributes.

function readMs(name: string, fallback: number): number {
  const value = parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name));
  return Number.isFinite(value) ? value : fallback;
}

// Floating surfaces render inside the Command root so they keep its fonts and tokens.
export const PortalContext = createContext<HTMLElement | null>(null);
export const usePortal = () => useContext(PortalContext);

// Text swap soft: the old value blurs out while the new one blurs in, in place.
// With quiet set, the text is replaced without motion (a ticking clock must not blur every second).
export function SoftSwap({
  value,
  quiet = false,
  align,
}: {
  value: string;
  quiet?: boolean;
  align?: "end";
}) {
  const ref = useRef<HTMLSpanElement | null>(null);
  // React renders the first text only. Later values are swapped in by the snippet's sequence.
  const [initial] = useState(value);
  const shown = useRef(value);
  const timer = useRef<number | null>(null);

  useEffect(() => {
    const element = ref.current;
    if (!element || shown.current === value) return;
    const previous = shown.current;
    shown.current = value;
    if (timer.current !== null) window.clearTimeout(timer.current);
    if (quiet) {
      element.classList.remove("is-swapping");
      element.style.removeProperty("width");
      element.textContent = value;
      return;
    }
    const out = document.createElement("span");
    out.className = "t-text-soft-old";
    out.setAttribute("aria-hidden", "true");
    out.textContent = previous;
    const incoming = document.createElement("span");
    incoming.className = "t-text-soft-new";
    incoming.textContent = value;

    const startWidth = element.getBoundingClientRect().width;
    element.classList.remove("is-swapping");
    element.replaceChildren(out, incoming);
    const endWidth = incoming.getBoundingClientRect().width;
    element.style.width = `${startWidth}px`;
    void element.offsetWidth;
    element.classList.add("is-swapping");
    element.style.width = `${endWidth}px`;

    timer.current = window.setTimeout(
      () => {
        element.classList.remove("is-swapping");
        element.style.removeProperty("width");
        element.textContent = value;
        timer.current = null;
      },
      Math.max(readMs("--text-soft-dur", 200), readMs("--text-soft-resize-dur", 240)) + 40,
    );
  }, [value, quiet]);

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    [],
  );

  return (
    <span
      ref={ref}
      className="t-text-soft"
      style={align ? ({ "--text-soft-align": align } as CSSProperties) : undefined}
    >
      {initial}
    </span>
  );
}

// Text states swap: the old text leaves upward, the new text arrives from below.
export function SwapText({ text, className }: { text: string; className?: string }) {
  const ref = useRef<HTMLSpanElement | null>(null);
  const shown = useRef(text);
  const [initial] = useState(text);

  useEffect(() => {
    const element = ref.current;
    if (!element || shown.current === text) return;
    element.classList.add("is-exit");
    const timer = window.setTimeout(() => {
      element.textContent = text;
      shown.current = text;
      element.classList.remove("is-exit");
      element.classList.add("is-enter-start");
      void element.offsetHeight;
      element.classList.remove("is-enter-start");
    }, readMs("--text-swap-dur", 150));
    return () => {
      window.clearTimeout(timer);
      if (shown.current !== text) {
        element.textContent = text;
        shown.current = text;
        element.classList.remove("is-exit");
      }
    };
  }, [text]);

  return (
    <span ref={ref} className={cx("t-text-swap", className)}>
      {initial}
    </span>
  );
}

// Success check: the tick draws in when it appears.
export function StepTick() {
  return (
    <span className="t-success-check" data-state="in" aria-hidden="true">
      <Check className="b-icon" />
    </span>
  );
}

// Tabs sliding: the pill follows the element marked is-active inside the bar.
function usePill(activeKey: string) {
  const barRef = useRef<HTMLElement | null>(null);
  const pillRef = useRef<HTMLSpanElement | null>(null);
  const placed = useRef(false);

  const move = useCallback((animate: boolean) => {
    const bar = barRef.current;
    const pill = pillRef.current;
    if (!bar || !pill) return;
    const tab = bar.querySelector<HTMLElement>(".is-active");
    if (!tab) {
      pill.style.width = "0px";
      return;
    }
    if (!animate) {
      const previous = pill.style.transition;
      pill.style.transition = "none";
      pill.style.transform = `translateX(${tab.offsetLeft}px)`;
      pill.style.width = `${tab.offsetWidth}px`;
      void pill.offsetWidth;
      pill.style.transition = previous;
    } else {
      pill.style.transform = `translateX(${tab.offsetLeft}px)`;
      pill.style.width = `${tab.offsetWidth}px`;
    }
  }, []);

  // First paint snaps the pill into place; later changes slide it.
  useLayoutEffect(() => {
    move(placed.current);
    placed.current = true;
  }, [activeKey, move]);

  useEffect(() => {
    const bar = barRef.current;
    if (!bar) return;
    const snap = () => move(false);
    window.addEventListener("resize", snap);
    // Counts and fonts arrive after the first paint and change the tab widths.
    const observer = new ResizeObserver(snap);
    observer.observe(bar);
    for (const child of Array.from(bar.children)) observer.observe(child);
    return () => {
      window.removeEventListener("resize", snap);
      observer.disconnect();
    };
  }, [move]);

  return { barRef, pillRef };
}

// Underline tabs (b-tabs). Children carry the class "b-tab t-tab", plus "is-active" on the current one.
export function TabLine({
  label,
  activeKey,
  children,
  role,
}: {
  label: string;
  activeKey: string;
  children: ReactNode;
  role?: "tablist";
}) {
  const { barRef, pillRef } = usePill(activeKey);
  const Tag = role ? "div" : "nav";
  return (
    <Tag
      ref={(node: HTMLElement | null) => {
        barRef.current = node;
      }}
      className="b-tabs t-tabs c-tabline"
      aria-label={label}
      role={role}
    >
      <span ref={pillRef} className="t-tabs-pill" aria-hidden="true" />
      {children}
    </Tag>
  );
}

// Segmented control (b-seg) with the sliding pill.
export function Seg<T extends string>({
  label,
  options,
  value,
  onChange,
  wide,
  className,
}: {
  label: string;
  options: Array<{ id: T; label: string }>;
  value: T;
  onChange: (next: T) => void;
  wide?: boolean;
  className?: string;
}) {
  const { barRef, pillRef } = usePill(value);
  return (
    <div
      ref={(node) => {
        barRef.current = node;
      }}
      className={cx("b-seg t-tabs c-seg", wide && "c-seg-wide", className)}
      role="group"
      aria-label={label}
    >
      <span ref={pillRef} className="t-tabs-pill" aria-hidden="true" />
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          className={cx("b-seg__item t-tab", option.id === value && "is-active")}
          aria-pressed={option.id === value}
          onClick={() => onChange(option.id)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

// Skeleton loader and reveal: the placeholder cross-fades into the loaded content.
export function Loaded({
  ready,
  skeleton,
  children,
  className,
  style,
}: {
  ready: boolean;
  skeleton: ReactNode;
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
}) {
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    if (!ready) return;
    const timer = window.setTimeout(() => setSettled(true), readMs("--reveal-dur", 400));
    return () => window.clearTimeout(timer);
  }, [ready]);
  const done = ready && settled;
  return (
    <div
      className={cx("t-skel c-skel", ready && "is-revealed", done && "is-settled", className)}
      style={style}
      aria-busy={!ready}
    >
      {done ? null : (
        <div className="t-skel-skeleton" aria-hidden="true">
          {skeleton}
        </div>
      )}
      <div className="t-skel-content">{ready ? children : null}</div>
    </div>
  );
}

export function Skel({ width, end }: { width: number | string; end?: boolean }) {
  return (
    <span
      className="b-skel is-pulsing"
      style={{ width, marginInlineStart: end ? "auto" : undefined }}
    />
  );
}

const SKEL_WIDTHS = [108, 176, 68, 60, 24, 64, 80, 56];

export function SkelTable({ columns, rows = 5 }: { columns: string[]; rows?: number }) {
  return (
    <div className="b-tablewrap">
      <table className="b-table">
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column} scope="col">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: rows }, (_, row) => (
            <tr key={row}>
              {columns.map((column, index) => (
                <td key={column}>
                  <Skel width={SKEL_WIDTHS[(index + row) % SKEL_WIDTHS.length]} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// Loading state for a table card (design C34).
export function TableSkeleton({ columns, rows }: { columns: string[]; rows?: number }) {
  return (
    <div className="b-card b-card--flush" style={{ padding: "8px 20px" }}>
      <SkelTable columns={columns} rows={rows} />
    </div>
  );
}

export function SkelLines({ rows = 4 }: { rows?: number }) {
  return (
    <div className="b-stack" style={{ gap: 14 }}>
      {Array.from({ length: rows }, (_, row) => (
        <Skel key={row} width={`${[72, 88, 54, 80, 64][row % 5]}%`} />
      ))}
    </div>
  );
}

// Error state for a list or panel (design C34): what failed, and a way to try again.
export function LoadError({
  title,
  message,
  onRetry,
}: {
  title?: string;
  message?: string;
  onRetry?: () => void;
}) {
  const { t } = useT("states");
  return (
    <div className="b-banner b-banner--danger" role="alert" style={{ alignItems: "center" }}>
      <TriangleAlert className="b-icon" style={{ marginTop: 0 }} aria-hidden />
      <div style={{ flex: "1 1 auto", minWidth: 0 }}>
        <p className="b-row__title">{title ?? t("errorTitle")}</p>
        <p>{message ?? t("errorBody")}</p>
      </div>
      {onRetry ? (
        <button className="b-btn" type="button" onClick={onRetry}>
          <RefreshCw className="b-icon" aria-hidden />
          {t("retry")}
        </button>
      ) : null}
    </div>
  );
}

export function Empty({
  title,
  children,
  action,
}: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="b-empty" role="status">
      <p className="b-empty__title">{title}</p>
      {children ? <p>{children}</p> : null}
      {action ? <div style={{ marginTop: 4 }}>{action}</div> : null}
    </div>
  );
}

// Dialog (design C35). Base UI traps focus, closes on Escape, and returns focus to the trigger.
// The open and close motion is the modal snippet: its classes follow the dialog's transition status.
export function Modal({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  wide,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  const portal = usePortal();
  return (
    <Dialog.Root open={open} onOpenChange={(next) => onOpenChange(next)}>
      <Dialog.Portal container={portal}>
        <Dialog.Backdrop className="b-scrim c-scrim" />
        <Dialog.Popup
          className={(state) =>
            cx(
              "b-dialog c-dialog t-modal",
              wide && "c-dialog--wide",
              state.open && state.transitionStatus !== "starting" && "is-open",
              state.transitionStatus === "ending" && "is-closing",
            )
          }
        >
          <Dialog.Title className="b-h2">{title}</Dialog.Title>
          {description ? (
            <Dialog.Description className="b-muted">{description}</Dialog.Description>
          ) : null}
          {children}
          {footer ? <div className="b-dialog__foot">{footer}</div> : null}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

// Toasts: short confirmations that leave by themselves.
type ToastKind = "ok" | "error";
type ToastItem = { id: number; text: string; open: boolean; kind: ToastKind };
const ToastContext = createContext<(text: string, kind?: ToastKind) => void>(() => undefined);
export const useToast = () => useContext(ToastContext);

const TOAST_VISIBLE_MS = 4200;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const counter = useRef(0);

  const push = useCallback((text: string, kind: ToastKind = "ok") => {
    counter.current += 1;
    const id = counter.current;
    const setOpen = (open: boolean) =>
      setItems((list) => list.map((item) => (item.id === id ? { ...item, open } : item)));
    setItems((list) => [...list.slice(-2), { id, text, open: false, kind }]);
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => setOpen(true)));
    window.setTimeout(() => setOpen(false), TOAST_VISIBLE_MS);
    window.setTimeout(
      () => setItems((list) => list.filter((item) => item.id !== id)),
      TOAST_VISIBLE_MS + readMs("--toast-close", 350) + 50,
    );
  }, []);

  return (
    <ToastContext.Provider value={push}>
      {children}
      <div className="c-toasts c-noprint" role="status" aria-live="polite">
        {items.map((item) => (
          <div
            key={item.id}
            className={cx("b-toast t-toast", item.open && "is-open")}
            role={item.kind === "error" ? "alert" : undefined}
          >
            {item.kind === "error" ? (
              <TriangleAlert className="b-icon" aria-hidden />
            ) : (
              <CircleCheck className="b-icon" aria-hidden />
            )}
            {item.text}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

// Status pills: always icon, word, and colour together. The word soft-swaps when the status changes.
const CASE_ICON: Record<string, LucideIcon> = {
  new: Clock,
  triage: Clock,
  verified: OctagonX,
  action: Send,
  monitoring: Eye,
  closed: CircleCheck,
};
const TAKEDOWN_ICON: Record<string, LucideIcon> = {
  draft: FileText,
  pending_approval: Clock,
  sent: Send,
  received: CircleCheck,
  in_progress: Clock,
  action_taken: CircleCheck,
  resolved: CircleCheck,
  cant_act: TriangleAlert,
  need_info: CircleHelp,
  escalated: TriangleAlert,
};
const INDICATOR_ICON: Record<string, LucideIcon> = {
  unknown: CircleDashed,
  suspicious: TriangleAlert,
  confirmed_fake: OctagonX,
  official: ShieldCheck,
  benign: CircleCheck,
  neutralized: CircleCheck,
};
const RISK_ICON: Record<string, LucideIcon> = {
  unregistered: CircleDashed,
  watch: Eye,
  warning: TriangleAlert,
  critical: OctagonX,
};

function StatusPill({
  tone,
  icon,
  label,
}: {
  tone: Tone;
  icon: LucideIcon | undefined;
  label: string;
}) {
  return (
    <Pill tone={tone} icon={icon}>
      <SoftSwap value={label} />
    </Pill>
  );
}

export function CaseStatusPill({ status }: { status: string }) {
  const { t } = useT("status.case");
  return (
    <StatusPill tone={caseStatusTone[status] ?? "plain"} icon={CASE_ICON[status]} label={t(status)} />
  );
}

export function SeverityPill({ severity }: { severity: Severity }) {
  const { t } = useT("status.severity");
  return <StatusPill tone={severityTone[severity]} icon={TriangleAlert} label={t(severity)} />;
}

export function TakedownStatusPill({ status }: { status: string }) {
  const { t } = useT("status.takedown");
  return (
    <StatusPill
      tone={takedownStatusTone[status] ?? "plain"}
      icon={TAKEDOWN_ICON[status]}
      label={t(status)}
    />
  );
}

export function IndicatorStatusPill({ status }: { status: string }) {
  const { t } = useT("status.indicator");
  return (
    <StatusPill
      tone={indicatorStatusTone[status] ?? "plain"}
      icon={INDICATOR_ICON[status]}
      label={t(status)}
    />
  );
}

export function RiskPill({ risk }: { risk: string }) {
  const { t } = useT("status.risk");
  return (
    <StatusPill tone={lookalikeRiskTone[risk] ?? "plain"} icon={RISK_ICON[risk]} label={t(risk)} />
  );
}

// The exposure clock: counts every second while the fake channel is live, then stops.
// The moment it stops, the final value soft-swaps in and the colour changes with it.
export function ExposureClock({
  from,
  until,
  className = "b-timer",
  style,
}: {
  from: string;
  until: string | null;
  className?: string;
  style?: CSSProperties;
}) {
  const { t } = useT("clock");
  const now = useNow(1000);
  const start = new Date(from).getTime();
  const stopped = until !== null;
  const end = stopped ? new Date(until).getTime() : now;
  const ready = stopped || now > 0;
  const text = ready ? hms(end - start) : "00:00:00";
  const total = Math.max(0, Math.floor((end - start) / 1000));
  const label = t(stopped ? "ariaStopped" : "ariaRunning", {
    hours: Math.floor(total / 3600),
    minutes: Math.floor((total % 3600) / 60),
  });
  return (
    <span
      className={cx(className, "c-timer", stopped ? "is-stopped" : "is-running")}
      style={style}
      role="timer"
      aria-label={label}
    >
      <SoftSwap value={text} quiet={!stopped} />
    </span>
  );
}

// Time left until a deadline, ticking down.
export function Countdown({ until, className = "b-timer" }: { until: string; className?: string }) {
  const now = useNow(1000);
  const left = now > 0 ? new Date(until).getTime() - now : 0;
  return (
    <span className={className} role="timer">
      {hms(left)}
    </span>
  );
}

export function CopyButton({ text, label }: { text: string; label: string }) {
  const toast = useToast();
  const { t } = useT("common");
  return (
    <button
      className="b-iconbtn"
      type="button"
      aria-label={label}
      onClick={() => {
        void navigator.clipboard?.writeText(text).then(() => toast(t("copied")));
      }}
    >
      <Copy className="b-icon" aria-hidden />
    </button>
  );
}

// The watermark block that stands in for a scam page screenshot (rule 3.5.1).
export function Watermark({ style }: { style?: CSSProperties }) {
  const { t } = useT("common");
  return (
    <div className="b-watermark" style={style}>
      {t("watermark")}
    </div>
  );
}
