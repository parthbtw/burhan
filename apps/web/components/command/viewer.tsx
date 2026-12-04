"use client";

import { createContext, useContext } from "react";
import type { DemoUser } from "@/lib/contracts";
import { isReadOnly, type Role } from "./roles";

// The persona the presenter is looking through. The server reads the
// same cookie to scope every API answer; this context only decides what the screens offer.
export const ViewerContext = createContext<DemoUser | null>(null);

export function useViewer() {
  const viewer = useContext(ViewerContext);
  if (!viewer) throw new Error("useViewer must be used inside the Command shell.");
  const role = viewer.role as Role;
  return {
    viewer,
    role,
    isAnalyst: role === "analyst" || role === "admin",
    readOnly: isReadOnly(role),
    isPartner: role === "partner",
  };
}
