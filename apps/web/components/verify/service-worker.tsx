"use client";

import { useEffect } from "react";

// Registers the offline shell for the installed app. Production only: in development a service
// worker would serve stale pages while the code changes.
export function RegisterServiceWorker() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    if (process.env.NODE_ENV !== "production") return;
    navigator.serviceWorker.register("/sw.js", { scope: "/verify" }).catch(() => {
      // Without a service worker the app still works; it only loses the offline shell.
    });
  }, []);
  return null;
}
