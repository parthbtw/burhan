"use client";

import Link from "next/link";
import { Download, FileText, Printer, Send } from "lucide-react";
import { Ev } from "@/components/shared/evidence";
import { apiGet, apiSend, useLive } from "@/lib/client/api";
import type { EvidencePack } from "@/lib/contracts";
import { caseHref, useAction } from "../bits";
import { EvidenceDocument, readEvidence } from "../evidence-doc";
import { downloadFile } from "../format";
import { useT, useWhen } from "../hooks";
import { Empty, LoadError, Loaded, SkelLines, useToast } from "../ui";
import { useViewer } from "../viewer";
import { CaseHead, MiniClock, useCase } from "./frame";

export function CustodyLog({ pack }: { pack: EvidencePack }) {
  const { t } = useT("evidence");
  const when = useWhen();
  const sent = pack.custody.some((event) => event.action === "sent");
  return (
    <div className="b-card b-card--flush">
      <div style={{ padding: "16px 20px 6px" }}>
        <h2 className="b-h3">{t("custodyTitle")}</h2>
        <p className="b-small">{t("custodyBody")}</p>
      </div>
      <div className="b-tablewrap">
        <table className="b-table">
          <thead>
            <tr>
              <th scope="col">{t("custody.event")}</th>
              <th scope="col">{t("custody.actor")}</th>
              <th scope="col">{t("custody.time")}</th>
              <th scope="col">{t("custody.hash")}</th>
            </tr>
          </thead>
          <tbody>
            {pack.custody.map((event, index) => (
              <tr key={`${event.created_at}-${index}`}>
                <td>
                  {t(`custody.action.${event.action}`)}
                  {event.note ? <p className="b-small">{event.note}</p> : null}
                </td>
                <td>{event.actor}</td>
                <td className="c-nowrap">{when.short(event.created_at)}</td>
                <td>
                  <Ev>{event.sha256.slice(0, 8)}</Ev>
                </td>
              </tr>
            ))}
            {sent ? null : (
              <tr>
                <td className="b-muted">{t("custody.action.sent")}</td>
                <td colSpan={3} className="b-muted">
                  {t("custody.notSent")}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function EvidenceTab() {
  const { t, rich } = useT("evidence");
  const { detail, key, refresh } = useCase();
  const { isAnalyst } = useViewer();
  const when = useWhen();
  const toast = useToast();
  const { busy, run } = useAction();
  const base = `/api/command/cases/${encodeURIComponent(key)}/evidence-pack`;
  // GET answers NOT_FOUND until a pack exists, so it is only asked for once the case has one.
  const pack = useLive<EvidencePack>(detail.latest_evidence_pack_id ? base : null);

  async function generate() {
    const created = await run("generate", () => apiSend<EvidencePack>(base));
    if (!created) return;
    refresh();
    pack.refresh();
    toast(t("created", { id: created.id }));
  }

  async function download() {
    const exported = await run("json", () => apiGet<EvidencePack>(`${base}?export=json`));
    if (!exported) return;
    downloadFile(`${exported.id}.json`, JSON.stringify(exported, null, 2), "application/json");
    pack.refresh();
  }

  async function print() {
    const exported = await run("pdf", () => apiGet<EvidencePack>(`${base}?export=pdf`));
    if (!exported) return;
    pack.refresh();
    window.print();
  }

  const current = pack.data;
  const recipients = current ? readEvidence(current).recipients : [];

  return (
    <>
      <CaseHead
        finding={
          current
            ? rich("finding", {
                id: current.id,
                name: current.created_by,
                at: when.at(current.created_at),
              })
            : detail.latest_evidence_pack_id
              ? null
              : t("findingNone")
        }
        actions={<MiniClock />}
      />

      {!detail.latest_evidence_pack_id ? (
        <Empty
          title={t("emptyTitle")}
          action={
            isAnalyst ? (
              <button
                className="b-btn b-btn--primary"
                type="button"
                disabled={busy !== null}
                onClick={() => void generate()}
              >
                <FileText className="b-icon" aria-hidden />
                {t("generate")}
              </button>
            ) : null
          }
        >
          {t(isAnalyst ? "emptyBody" : "emptyBodyReadOnly")}
        </Empty>
      ) : pack.error && !current ? (
        <LoadError title={t("errorTitle")} message={pack.error.message} onRetry={pack.refresh} />
      ) : (
        <Loaded
          ready={Boolean(current)}
          skeleton={
            <div className="b-card">
              <SkelLines rows={8} />
            </div>
          }
        >
          {current ? (
            <div className="b-grid b-grid--main" style={{ alignItems: "start" }}>
              <EvidenceDocument pack={current} />
              <div className="b-stack c-noprint" style={{ gap: 20, minWidth: 0 }}>
                <div className="b-card b-stack" style={{ gap: 12 }}>
                  <div>
                    <h2 className="b-h3">{t("useTitle")}</h2>
                    <p className="b-small" style={{ marginTop: 2 }}>
                      {t("useBody")}
                    </p>
                  </div>
                  {isAnalyst ? (
                    <Link className="b-btn b-btn--primary b-btn--block" href={caseHref(detail.ref, "takedowns")}>
                      <Send className="b-icon" aria-hidden />
                      {t("prepare")}
                    </Link>
                  ) : null}
                  <button
                    className="b-btn b-btn--block"
                    type="button"
                    disabled={busy !== null}
                    onClick={() => void download()}
                  >
                    <Download className="b-icon" aria-hidden />
                    {t("download")}
                  </button>
                  <button
                    className="b-btn b-btn--block"
                    type="button"
                    disabled={busy !== null}
                    onClick={() => void print()}
                  >
                    <Printer className="b-icon" aria-hidden />
                    {t("print")}
                  </button>
                  {isAnalyst ? (
                    <button
                      className="b-btn b-btn--ghost b-btn--block"
                      type="button"
                      disabled={busy !== null}
                      onClick={() => void generate()}
                    >
                      {t("newVersion")}
                    </button>
                  ) : null}
                </div>
                <CustodyLog pack={current} />
                <div className="b-well b-stack" style={{ gap: 6 }}>
                  <h2 className="b-h3">{t("hashTitle")}</h2>
                  <p className="b-muted">{t("hashBody")}</p>
                  {recipients.length > 0 ? (
                    <p className="b-small">
                      {t("recipients", { names: recipients.map((item) => item.partner).join(", ") })}
                    </p>
                  ) : null}
                </div>
              </div>
            </div>
          ) : null}
        </Loaded>
      )}
    </>
  );
}
