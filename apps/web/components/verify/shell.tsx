"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { Check } from "lucide-react";
import { useTranslations } from "next-intl";
import { cx } from "./format";

interface ShellContextValue {
  // Sheets render inside the shell so they inherit its fonts and reading direction.
  portal: RefObject<HTMLDivElement | null>;
  // Says something to screen reader users without moving focus.
  announce: (text: string) => void;
  // Shows a short confirmation at the bottom of the screen.
  toast: (text: string) => void;
}

const ShellContext = createContext<ShellContextValue | null>(null);

export function useShell(): ShellContextValue {
  const value = useContext(ShellContext);
  if (!value) throw new Error("useShell must be used inside VerifyShell");
  return value;
}

const TOAST_VISIBLE_MS = 4000;

export function VerifyShell({ children, fontClassName }: { children: ReactNode; fontClassName: string }) {
  const t = useTranslations("verify");
  const portal = useRef<HTMLDivElement | null>(null);
  const hideTimer = useRef<number | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [toastState, setToastState] = useState<{ text: string; open: boolean }>({ text: "", open: false });

  const announce = useCallback((text: string) => setAnnouncement(text), []);

  const toast = useCallback((text: string) => {
    if (hideTimer.current !== null) window.clearTimeout(hideTimer.current);
    setToastState({ text, open: true });
    hideTimer.current = window.setTimeout(() => {
      setToastState((current) => ({ ...current, open: false }));
      hideTimer.current = null;
    }, TOAST_VISIBLE_MS);
  }, []);

  useEffect(
    () => () => {
      if (hideTimer.current !== null) window.clearTimeout(hideTimer.current);
    },
    [],
  );

  const value = useMemo(() => ({ portal, announce, toast }), [announce, toast]);

  return (
    <ShellContext.Provider value={value}>
      <div className="v-backdrop">
        <div className={cx("b-root b-root--verify b-phone v-shell", fontClassName)}>
          <a className="v-skip" href="#v-main">
            {t("nav.skip")}
          </a>
          {children}
          <div className="sr-only" role="status" aria-live="polite">
            {announcement}
          </div>
          <div className="v-toastwrap" role="status" aria-live="polite">
            <div className={cx("b-toast t-toast", toastState.open && "is-open")}>
              {toastState.text ? <Check className="b-icon" aria-hidden /> : null}
              {toastState.text}
            </div>
          </div>
          <div ref={portal} />
        </div>
      </div>
    </ShellContext.Provider>
  );
}
