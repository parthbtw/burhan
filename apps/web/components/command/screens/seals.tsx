"use client";

import { useState, type FormEvent } from "react";
import { CircleCheck, Clock4, Copy, Stamp, TriangleAlert } from "lucide-react";
import { Ev } from "@/components/shared/evidence";
import { Pill } from "@/components/shared/status";
import { apiSend, useLive } from "@/lib/client/api";
import type { RegistryChannel, SealRecord } from "@/lib/contracts";
import { PageHead, useAction } from "../bits";
import { cx, longDay, shortDay } from "../format";
import { useT, useWhen } from "../hooks";
import { EvidenceText } from "../text";
import { LoadError, Loaded, TableSkeleton, useToast } from "../ui";

interface SealsData {
  seals: SealRecord[];
  fake_attempts: Array<{ id: string; code_input: string; result: string; created_at: string }>;
}
interface DirectoryData {
  entities: Array<{ slug: string; name: { en: string; ar: string }; seal_adopted: boolean }>;
}

const DEFAULT_MESSAGE =
  "Fujairah Finance Department: Your trade licence fee of AED 1,200 is due on 30 Nov 2026. Pay only through fujairah.ae.";
const ARABIC = /[؀-ۿ]/;

export function SealsScreen() {
  const { t } = useT("seals");
  const common = useT("common").t;
  const when = useWhen();
  const toast = useToast();
  const { busy, run } = useAction();
  const seals = useLive<SealsData>("/api/command/seals");
  const directory = useLive<DirectoryData>("/api/directory");
  const registry = useLive<{ channels: RegistryChannel[] }>("/api/command/registry");

  const issuers = (directory.data?.entities ?? []).filter((item) => item.seal_adopted);
  const [entityPick, setEntityPick] = useState<string | null>(null);
  const entity = entityPick ?? issuers[0]?.slug ?? "";
  const senders = (registry.data?.channels ?? []).filter(
    (row) => row.entity_slug === entity && row.channel_type === "sms_sender_id" && row.status !== "retired",
  );
  const [senderPick, setSenderPick] = useState<string | null>(null);
  const sender = senders.find((row) => row.display_value === senderPick) ?? senders[0];
  const [channel, setChannel] = useState<"sms" | "email">("sms");
  const [message, setMessage] = useState(DEFAULT_MESSAGE);
  const [bind, setBind] = useState(false);
  const [recipient, setRecipient] = useState("");
  const [issued, setIssued] = useState<SealRecord | null>(null);

  const log = seals.data?.seals ?? [];
  const attempts = seals.data?.fake_attempts ?? [];
  const active = log.filter((row) => row.status === "active").length;
  const expired = log.filter((row) => row.status === "expired").length;
  const unknown = attempts.filter((row) => row.result === "unknown").length;

  // The same code and result are one row, with a count.
  const grouped = [...attempts]
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .reduce<Array<{ key: string; code: string; result: string; count: number; last: string }>>((rows, attempt) => {
      const key = `${attempt.code_input}|${attempt.result}`;
      const existing = rows.find((row) => row.key === key);
      if (existing) existing.count += 1;
      else rows.push({ key, code: attempt.code_input, result: attempt.result, count: 1, last: attempt.created_at });
      return rows;
    }, []);

  async function issue(event: FormEvent) {
    event.preventDefault();
    if (!sender || !message.trim()) return;
    const result = await run("issue", () =>
      apiSend<SealRecord>("/api/command/seals", {
        entity_slug: entity,
        sender_id: sender.display_value,
        text: message.trim(),
        channel,
        language: ARABIC.test(message) ? "ar" : "en",
        ...(bind && recipient.trim() ? { recipient: recipient.trim() } : {}),
      }),
    );
    if (!result) return;
    setIssued(result);
    seals.refresh();
    toast(t("issuedToast", { code: result.code }));
  }

  const resultLabel = (result: string) => (t.has(`result.${result}`) ? t(`result.${result}`) : result);
  const columns = [t("col.code"), t("col.sender"), t("col.issued"), t("col.expires"), t("col.status"), t("col.verified")];

  return (
    <div className="b-page">
      <PageHead
        title={t("title")}
        finding={
          seals.data
            ? unknown > 0
              ? t("findingUnknown", { count: unknown })
              : t("findingClear", { active })
            : null
        }
      />

      <div style={{ display: "flex", flexWrap: "wrap", gap: 24, alignItems: "flex-start" }}>
        <form className="b-card b-stack" style={{ flex: "5 1 400px", minWidth: 0 }} onSubmit={issue}>
          <div className="b-spread">
            <h2 className="b-h2">{t("sendTitle")}</h2>
            <span className="b-small">{t("templatesOnly")}</span>
          </div>
          <div className="b-grid b-grid--2" style={{ gap: 16, alignItems: "end" }}>
            <div className="b-field">
              <label htmlFor="seal-entity">{t("entity")}</label>
              <select className="b-select" id="seal-entity" value={entity} onChange={(event) => setEntityPick(event.target.value)}>
                {issuers.map((item) => (
                  <option key={item.slug} value={item.slug}>
                    {item.name.en}
                  </option>
                ))}
              </select>
            </div>
            <div className="b-field">
              <div className="b-spread">
                <label className="b-field__label" htmlFor="seal-sender">
                  {t("sender")}
                </label>
                {sender?.is_placeholder ? <Pill>{common("demoPlaceholder")}</Pill> : null}
              </div>
              <select
                className="b-select"
                id="seal-sender"
                value={sender?.display_value ?? ""}
                onChange={(event) => setSenderPick(event.target.value)}
              >
                {senders.map((row) => (
                  <option key={row.id} value={row.display_value}>
                    {row.display_value}
                  </option>
                ))}
              </select>
            </div>
            <div className="b-field">
              <label htmlFor="seal-channel">{t("channel")}</label>
              <select className="b-select" id="seal-channel" value={channel} onChange={(event) => setChannel(event.target.value as typeof channel)}>
                <option value="sms">{t("channelSms")}</option>
                <option value="email">{t("channelEmail")}</option>
              </select>
            </div>
            <div className="b-field">
              <label htmlFor="seal-valid">{t("validFor")}</label>
              <select className="b-select" id="seal-valid" disabled>
                <option>{t("thirtyDays")}</option>
              </select>
            </div>
          </div>
          <div className="b-field">
            <label htmlFor="seal-message">{t("message")}</label>
            <textarea
              className="b-textarea"
              id="seal-message"
              rows={4}
              dir="auto"
              style={{ minHeight: 104 }}
              maxLength={1000}
              value={message}
              onChange={(event) => {
                setMessage(event.target.value);
                setIssued(null);
              }}
            />
            <span className="b-hint">{t("messageHint")}</span>
          </div>
          <div className="b-spread" style={{ alignItems: "flex-start" }}>
            <div>
              <p className="b-field__label" id="seal-bind-label">
                {t("bind")} <span className="b-muted">{t("optional")}</span>
              </p>
              <p className="b-hint">{t("bindHint")}</p>
            </div>
            <button
              className={cx("b-toggle", bind && "is-on")}
              type="button"
              role="switch"
              aria-checked={bind}
              aria-labelledby="seal-bind-label"
              onClick={() => setBind((value) => !value)}
            />
          </div>
          {bind ? (
            <div className="b-field">
              <label htmlFor="seal-recipient">{t("recipient")}</label>
              <input
                className="b-input b-mono"
                id="seal-recipient"
                type="tel"
                inputMode="tel"
                maxLength={20}
                placeholder="+971 50 555 0100"
                value={recipient}
                onChange={(event) => setRecipient(event.target.value)}
              />
              <span className="b-hint">{t("recipientHint")}</span>
            </div>
          ) : null}
          <div>
            <button className="b-btn b-btn--primary" type="submit" disabled={busy !== null || !sender || !message.trim()}>
              <Stamp className="b-icon" aria-hidden />
              {t("issue")}
            </button>
          </div>
          <div className="b-well b-tile--mint-soft b-stack" style={{ gap: 8 }} aria-live="polite">
            <div className="b-spread" style={{ flexWrap: "wrap" }}>
              <span className="b-label">{t(issued ? "sealedLabel" : "previewLabel")}</span>
              {sender ? (
                <span className="b-small">
                  {t("from")} <Ev>{issued?.sender_id ?? sender.display_value}</Ev>
                </span>
              ) : null}
            </div>
            <p dir="auto" style={{ whiteSpace: "pre-wrap" }}>
              {issued ? (
                <EvidenceText text={issued.sealed_text ?? `${issued.display_text ?? ""} ${issued.code}`} />
              ) : (
                <>
                  <EvidenceText text={message} /> <span className="b-muted">{t("codePending")}</span>
                </>
              )}
            </p>
            {issued ? (
              <div className="b-spread" style={{ flexWrap: "wrap" }}>
                <span className="b-small">{t("expires", { date: longDay(issued.expires_at) })}</span>
                <button
                  className="b-btn b-btn--sm"
                  type="button"
                  onClick={() => {
                    void navigator.clipboard
                      ?.writeText(issued.sealed_text ?? "")
                      .then(() => toast(common("copied")));
                  }}
                >
                  <Copy className="b-icon" aria-hidden />
                  {t("copyMessage")}
                </button>
              </div>
            ) : null}
          </div>
        </form>

        <div className="b-stack" style={{ flex: "6 1 480px", minWidth: 0, gap: 24 }}>
          {seals.error ? (
            <LoadError title={t("errorTitle")} message={seals.error.message} onRetry={seals.refresh} />
          ) : (
            <Loaded ready={Boolean(seals.data)} className="b-stack" style={{ gap: 24 }} skeleton={<TableSkeleton columns={columns} rows={3} />}>
              <div className="b-stack" style={{ gap: 24 }}>
                <div className="b-card b-card--flush" style={{ paddingBottom: 6 }}>
                  <div className="b-spread" style={{ padding: "16px 20px 6px" }}>
                    <h2 className="b-h2">{t("logTitle")}</h2>
                    <span className="b-small">{t("logCount", { active, expired })}</span>
                  </div>
                  <div className="b-tablewrap">
                    <table className="b-table" aria-label={t("logLabel")}>
                      <thead>
                        <tr>
                          {columns.map((column, index) => (
                            <th key={column} scope="col" className={index === 5 ? "b-num" : undefined}>
                              {column}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {log.map((row) => (
                          <tr key={row.id}>
                            <td>
                              <Ev>{row.code}</Ev>
                            </td>
                            <td>
                              <Ev>{row.sender_id}</Ev>
                            </td>
                            <td>{shortDay(row.issued_at)}</td>
                            <td>{longDay(row.expires_at)}</td>
                            <td>
                              {row.status === "active" ? (
                                <Pill tone="ok" icon={CircleCheck}>
                                  {t("status.active")}
                                </Pill>
                              ) : (
                                <Pill icon={Clock4}>{t(`status.${row.status}`)}</Pill>
                              )}
                            </td>
                            <td className="b-num">{row.verify_count}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="b-card b-tile--blush-soft">
                  <div className="b-card__head">
                    <h2 className="b-h2">{t("attemptsTitle")}</h2>
                    <span className="b-small">{t("attemptsCount", { count: attempts.length })}</span>
                  </div>
                  {grouped.length === 0 ? (
                    <p className="b-muted">{t("attemptsNone")}</p>
                  ) : (
                    <div className="b-list">
                      {grouped.map((row) => (
                        <div key={row.key} className="b-row" style={{ alignItems: "flex-start" }}>
                          <div className="b-row__main">
                            <div className="b-row-gap">
                              <Ev>{row.code}</Ev>
                              <Pill tone="warn" icon={TriangleAlert}>
                                {resultLabel(row.result)}
                              </Pill>
                            </div>
                            <p className="b-row__sub" style={{ marginTop: 4 }}>
                              {t.has(`resultBody.${row.result}`) ? t(`resultBody.${row.result}`) : null}{" "}
                              {t("attemptLine", { count: row.count, when: when.long(row.last) })}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                  <p className="b-small" style={{ marginTop: 10 }}>
                    {t("attemptsPrivacy")}
                  </p>
                </div>
              </div>
            </Loaded>
          )}
          {directory.error || registry.error ? (
            <LoadError
              title={t("formErrorTitle")}
              message={(directory.error ?? registry.error)?.message}
              onRetry={() => {
                directory.refresh();
                registry.refresh();
              }}
            />
          ) : null}
        </div>
      </div>
    </div>
  );
}
