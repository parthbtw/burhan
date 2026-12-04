"use client";

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { Check } from "lucide-react";
import { cx } from "./format";

// React wiring for the transitions.dev snippets in motion.css. The CSS is the published snippet;
// these components only set the documented classes and attributes.

function readMs(name: string, fallback: number): number {
  const value = parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name));
  return Number.isFinite(value) ? value : fallback;
}

// Text states swap: the old text leaves upward, the new text arrives from below.
export function SwapText({ text, className }: { text: string; className?: string }) {
  const ref = useRef<HTMLSpanElement | null>(null);
  const shown = useRef(text);
  // React renders the first text only. Later texts are swapped in by the three-phase sequence.
  const [initial] = useState(text);

  useEffect(() => {
    const element = ref.current;
    if (!element || shown.current === text) return;
    const duration = readMs("--text-swap-dur", 150);
    element.classList.add("is-exit");
    const timer = window.setTimeout(() => {
      element.textContent = text;
      shown.current = text;
      element.classList.remove("is-exit");
      element.classList.add("is-enter-start");
      void element.offsetHeight;
      element.classList.remove("is-enter-start");
    }, duration);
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

// Success check: wraps an icon; the tick draws in when it appears.
export function SuccessCheck({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span className={cx("t-success-check", className)} data-state="in" aria-hidden="true">
      {children}
    </span>
  );
}

// Texts reveal: the lines inside rise in one after another, once.
export function Reveal({ children, className }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [phase, setPhase] = useState<"start" | "shown" | "settled">("start");

  // A timer, not an animation frame: frames do not run while the tab is in the background,
  // and the content must never stay hidden. The reflow makes sure the starting state was drawn.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void ref.current?.offsetHeight;
      setPhase("shown");
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (phase !== "shown") return;
    const total = readMs("--stagger-dur", 500) + readMs("--stagger-stagger", 40) * 6;
    const timer = window.setTimeout(() => setPhase("settled"), total);
    return () => window.clearTimeout(timer);
  }, [phase]);

  return (
    <div
      ref={ref}
      className={cx("t-stagger", phase !== "start" && "is-shown", phase === "settled" && "is-settled", className)}
    >
      {children}
    </div>
  );
}

export function RevealLine({ order, children, className }: { order: 1 | 2 | 3 | 4 | 5 | 6; children: ReactNode; className?: string }) {
  return <div className={cx("t-stagger-line", `t-stagger-line--${order}`, className)}>{children}</div>;
}

// Streaming text: each word resolves through a soft cross-blur as it arrives.
export function StreamWord({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLSpanElement | null>(null);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    void element.offsetWidth;
    element.classList.add("is-in");
  }, []);
  return (
    <span ref={ref} className="t-stream-w">
      {children}
    </span>
  );
}

// Tabs sliding: the b-seg segmented control with a pill that slides to the active tab.
export function SegTabs<T extends string>({
  tabs,
  value,
  onChange,
  label,
  panelId,
}: {
  tabs: Array<{ id: T; label: string }>;
  value: T;
  onChange: (next: T) => void;
  label: string;
  panelId: string;
}) {
  const baseId = useId();
  const barRef = useRef<HTMLDivElement | null>(null);
  const pillRef = useRef<HTMLSpanElement | null>(null);
  const placed = useRef(false);

  const move = useCallback((animate: boolean) => {
    const bar = barRef.current;
    const pill = pillRef.current;
    const tab = bar?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!bar || !pill || !tab) return;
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
  }, [value, move]);

  useEffect(() => {
    const bar = barRef.current;
    if (!bar || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => move(false));
    observer.observe(bar);
    return () => observer.disconnect();
  }, [move]);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const index = tabs.findIndex((tab) => tab.id === value);
    const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
    let next = index;
    if (event.key === "ArrowRight") next = index + (rtl ? -1 : 1);
    else if (event.key === "ArrowLeft") next = index + (rtl ? 1 : -1);
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = tabs.length - 1;
    else return;
    event.preventDefault();
    const target = tabs[(next + tabs.length) % tabs.length];
    onChange(target.id);
    document.getElementById(`${baseId}-${target.id}`)?.focus();
  }

  return (
    <div ref={barRef} className="b-seg t-tabs" role="tablist" aria-label={label} onKeyDown={onKeyDown}>
      <span ref={pillRef} className="t-tabs-pill" aria-hidden="true" />
      {tabs.map((tab) => {
        const selected = tab.id === value;
        return (
          <button
            key={tab.id}
            id={`${baseId}-${tab.id}`}
            className={cx("b-seg__item t-tab", selected && "is-active")}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-controls={panelId}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(tab.id)}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}

// Toggle: the b-toggle switch with a thumb that travels and settles.
export function Toggle({
  checked,
  onChange,
  labelledBy,
  describedBy,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  labelledBy: string;
  describedBy?: string;
}) {
  // The settle animation only plays after the first interaction, never on load.
  const [touched, setTouched] = useState(false);
  return (
    <button
      className={cx("b-toggle t-toggle", checked && "is-on", touched && "is-init")}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      data-on={checked ? "true" : "false"}
      onClick={() => {
        setTouched(true);
        onChange(!checked);
      }}
    >
      <span className="t-toggle-thumb" />
    </button>
  );
}

// Checkbox check: the b-check row; the box fills, then the tick draws.
export function CheckRow({
  checked,
  onChange,
  children,
  className,
  label,
  as: Tag = "label",
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  children: ReactNode;
  className?: string;
  // Spoken name when the visible content is more than a short label.
  label?: string;
  as?: "label" | "li" | "div";
}) {
  return (
    <Tag className={cx("b-check", checked && "is-done", className)}>
      <button
        className="b-check__box t-check"
        type="button"
        role="checkbox"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
      >
        <Check className="b-icon" aria-hidden />
      </button>
      {children}
    </Tag>
  );
}

// Skeleton loader and reveal: the skeleton cross-fades into the loaded content.
export function SkeletonReveal({
  loading,
  skeleton,
  children,
  className,
}: {
  loading: boolean;
  skeleton: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  // The loaded layer mounts first; "revealed" starts the cross-fade right after, "settled" removes the skeleton.
  const ref = useRef<HTMLDivElement | null>(null);
  const [phase, setPhase] = useState<"skeleton" | "revealed" | "settled">(loading ? "skeleton" : "settled");

  useEffect(() => {
    if (loading || phase !== "skeleton") return;
    // A timer, not an animation frame, so a background tab still gets its content.
    const timer = window.setTimeout(() => {
      void ref.current?.offsetHeight;
      setPhase("revealed");
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loading, phase]);

  useEffect(() => {
    if (phase !== "revealed") return;
    const timer = window.setTimeout(() => setPhase("settled"), readMs("--reveal-dur", 400));
    return () => window.clearTimeout(timer);
  }, [phase]);

  const settled = phase === "settled" && !loading;
  return (
    <div
      ref={ref}
      className={cx("t-skel v-skel", !loading && phase !== "skeleton" && "is-revealed", settled && "is-settled", className)}
    >
      {settled ? null : (
        <div key="skeleton" className="t-skel-skeleton" aria-hidden="true">
          {skeleton}
        </div>
      )}
      {loading ? null : (
        <div key="content" className="t-skel-content">
          {children}
        </div>
      )}
    </div>
  );
}
