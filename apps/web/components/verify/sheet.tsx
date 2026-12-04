"use client";

import type { ReactNode } from "react";
import { Dialog } from "@base-ui/react/dialog";
import { useShell } from "./shell";
import { cx } from "./format";

interface SheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}

// A bottom sheet on a phone and a centred dialog on a laptop (DESIGN.md section 5).
// Base UI traps focus, closes on Escape and on a tap outside, and returns focus to where it was.
// The open and close motion is the transitions.dev modal snippet: its is-open and is-closing
// classes follow the dialog's own transition status.
export function Sheet({ open, onOpenChange, children }: SheetProps) {
  const { portal } = useShell();
  return (
    <Dialog.Root open={open} onOpenChange={(next) => onOpenChange(next)}>
      <Dialog.Portal container={portal}>
        <Dialog.Backdrop className="b-scrim v-scrim" />
        <Dialog.Popup
          className={(state) =>
            cx(
              "b-bsheet v-sheet t-modal",
              state.open && state.transitionStatus !== "starting" && "is-open",
              state.transitionStatus === "ending" && "is-closing",
            )
          }
        >
          <span className="b-bsheet__grip" aria-hidden="true" />
          {children}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export const SheetTitle = Dialog.Title;
export const SheetDescription = Dialog.Description;
export const SheetClose = Dialog.Close;
