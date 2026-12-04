"use client";

import { useState } from "react";
import { Info } from "lucide-react";
import { ApiError, apiSend } from "@/lib/client/api";
import { useT } from "../hooks";
import { homeFor } from "../roles";
import { useToast } from "../ui";

// An analyst, legal, or comms persona opened the partner area. Partner requests are scoped to
// one partner on the server, so this view explains instead of showing anything.
export function NotPartner() {
  const { t } = useT("partner.gate");
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  async function switchToHosting() {
    setBusy(true);
    try {
      await apiSend("/api/demo/view-as", { demo_user_id: "partner-hosting" });
      // A full reload lets the server-side guards and scoped APIs answer for the new persona.
      window.location.assign(homeFor("partner"));
    } catch (caught) {
      setBusy(false);
      toast(caught instanceof ApiError ? caught.message : t("failed"), "error");
    }
  }

  return (
    <div className="b-page">
      <div className="b-titlebar">
        <div>
          <h1 className="b-h1">{t("title")}</h1>
          <p className="b-muted">{t("finding")}</p>
        </div>
      </div>
      <div className="b-banner b-banner--info" role="note">
        <Info className="b-icon" aria-hidden />
        <p>{t("body")}</p>
      </div>
      <div>
        <button className="b-btn b-btn--primary" type="button" disabled={busy} onClick={() => void switchToHosting()}>
          {t("switch")}
        </button>
      </div>
      <p className="b-small">{t("note")}</p>
    </div>
  );
}
