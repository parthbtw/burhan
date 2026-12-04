"use client";

import { useState, type FormEvent } from "react";
import { Menu } from "@base-ui/react/menu";
import {
  Archive,
  ArrowUpRight,
  AtSign,
  CircleCheck,
  Clock4,
  Download,
  Ellipsis,
  Globe,
  Info,
  Lock,
  Mail,
  MessageSquare,
  Phone,
  Plus,
  Smartphone,
  type LucideIcon,
} from "lucide-react";
import { Ev } from "@/components/shared/evidence";
import { Pill, type Tone } from "@/components/shared/status";
import { apiSend, useLive } from "@/lib/client/api";
import type { RegistryChannel } from "@/lib/contracts";
import { PageHead, useAction } from "../bits";
import { DAY, cx, downloadFile, longDay, toCsv } from "../format";
import { useT, useWhen } from "../hooks";
import { Empty, LoadError, Loaded, Modal, TableSkeleton, usePortal, useToast } from "../ui";

type Status = RegistryChannel["status"];
type ChannelType = RegistryChannel["channel_type"];

const TYPE_ICON: Record<ChannelType, LucideIcon> = {
  domain: Globe,
  website_url: Globe,
  email_domain: Mail,
  sms_sender_id: MessageSquare,
  phone_number: Phone,
  social_account: AtSign,
  mobile_app: Smartphone,
  payment_page: Lock,
};
const TYPES = Object.keys(TYPE_ICON) as ChannelType[];
const STATUS_LOOK: Record<Status, { tone: Tone; icon: LucideIcon }> = {
  pending: { tone: "plain", icon: Clock4 },
  active: { tone: "ok", icon: CircleCheck },
  delegated: { tone: "info", icon: ArrowUpRight },
  retired: { tone: "neutral", icon: Archive },
};
const STATUSES: Status[] = ["pending", "active", "delegated", "retired"];

// A placeholder channel has no real value to show (rule 3.5.7: never invent official facts).
const hasValue = (row: RegistryChannel) => !row.value.startsWith("placeholder:");
const dateInput = (iso: string | null) =>
  iso ? new Date(new Date(iso).getTime() + 4 * 3_600_000).toISOString().slice(0, 10) : "";
const fromDateInput = (value: string) => (value ? new Date(`${value}T00:00:00+04:00`).toISOString() : null);

interface Draft {
  id: string | null;
  entity_slug: string;
  channel_type: ChannelType;
  value: string;
  owner_name: string;
  owner_role: string;
  source_url: string;
  verified_on: string;
  renewal_on: string;
}

function StatusPill({ status }: { status: Status }) {
  const { t } = useT("registry.status");
  const look = STATUS_LOOK[status];
  return (
    <Pill tone={look.tone} icon={look.icon}>
      {t(status)}
    </Pill>
  );
}

export function RegistryScreen() {
  const { t, rich } = useT("registry");
  const common = useT("common").t;
  const when = useWhen();
  const toast = useToast();
  const portal = usePortal();
  const { busy, run } = useAction();
  const list = useLive<{ channels: RegistryChannel[] }>("/api/command/registry");
  const [entity, setEntity] = useState<string | null>(null);
  const [type, setType] = useState<"all" | ChannelType>("all");
  const [status, setStatus] = useState<"all" | Status>("all");
  const [draft, setDraft] = useState<Draft | null>(null);

  const all = list.data?.channels ?? [];
  const entities = [...new Map(all.map((row) => [row.entity_slug, row.entity_name.en])).entries()];
  const currentEntity = entity ?? entities[0]?.[0] ?? "";
  const ofEntity = all.filter((row) => row.entity_slug === currentEntity);
  const shown = ofEntity.filter(
    (row) => (type === "all" || row.channel_type === type) && (status === "all" || row.status === status),
  );
  const verified = ofEntity.filter((row) => !row.is_placeholder).length;
  const waiting = ofEntity.filter((row) => row.is_placeholder && row.status !== "retired");

  const columns = [
    t("col.type"),
    t("col.value"),
    t("col.status"),
    t("col.owner"),
    t("col.source"),
    t("col.renewal"),
    t("col.actions"),
  ];

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) =>
    setDraft((current) => (current ? { ...current, [key]: value } : current));

  function openAdd() {
    setDraft({
      id: null,
      entity_slug: currentEntity,
      channel_type: "website_url",
      value: "",
      owner_name: "",
      owner_role: "",
      source_url: "",
      verified_on: "",
      renewal_on: "",
    });
  }

  function openEdit(row: RegistryChannel) {
    setDraft({
      id: row.id,
      entity_slug: row.entity_slug,
      channel_type: row.channel_type,
      value: hasValue(row) ? row.display_value : "",
      owner_name: row.owner_name ?? "",
      owner_role: row.owner_role ?? "",
      source_url: row.source_url ?? "",
      verified_on: dateInput(row.verified_at),
      renewal_on: dateInput(row.renewal_due_at),
    });
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!draft) return;
    const verifiedAt = fromDateInput(draft.verified_on);
    const renewalAt = fromDateInput(draft.renewal_on);
    const result = draft.id
      ? await run("save", () =>
          apiSend<RegistryChannel>(
            "/api/command/registry",
            {
              id: draft.id,
              ...(draft.value.trim() ? { display_value: draft.value.trim() } : {}),
              owner_name: draft.owner_name.trim() || null,
              owner_role: draft.owner_role.trim() || null,
              source_url: draft.source_url.trim() || null,
              verified_at: verifiedAt,
              renewal_due_at: renewalAt,
            },
            "PATCH",
          ),
        )
      : await run("save", () =>
          apiSend<RegistryChannel>("/api/command/registry", {
            entity_slug: draft.entity_slug,
            channel_type: draft.channel_type,
            value: draft.value.trim(),
            ...(draft.owner_name.trim() ? { owner_name: draft.owner_name.trim() } : {}),
            ...(draft.owner_role.trim() ? { owner_role: draft.owner_role.trim() } : {}),
            ...(draft.source_url.trim() ? { source_url: draft.source_url.trim() } : {}),
            ...(verifiedAt ? { verified_at: verifiedAt } : {}),
            ...(renewalAt ? { renewal_due_at: renewalAt } : {}),
          }),
        );
    if (!result) return;
    setDraft(null);
    setEntity(result.entity_slug);
    list.refresh();
    toast(result.is_placeholder ? t("savedPlaceholder") : t("saved"));
  }

  async function setLifecycle(row: RegistryChannel, next: Status) {
    const result = await run(`life-${row.id}`, () =>
      apiSend<RegistryChannel>("/api/command/registry", { id: row.id, status: next }, "PATCH"),
    );
    if (!result) return;
    list.refresh();
    toast(t("lifecycleSet", { status: t(`status.${next}`) }));
  }

  function exportChecklist() {
    downloadFile(
      "burhan-registry-checklist.csv",
      toCsv([
        [t("col.type"), t("col.value"), t("needs")],
        ...waiting.map((row) => [
          t(`type.${row.channel_type}`),
          hasValue(row) ? row.display_value : "",
          t(hasValue(row) ? "needsSource" : "needsValue"),
        ]),
      ]),
      "text/csv",
    );
  }

  return (
    <div className="b-page">
      <PageHead
        title={t("title")}
        finding={list.data ? t("finding", { verified, waiting: waiting.length }) : null}
        actions={
          <button className="b-btn b-btn--primary" type="button" onClick={openAdd} disabled={!list.data}>
            <Plus className="b-icon" aria-hidden />
            {t("add")}
          </button>
        }
      />

      {list.error ? (
        <LoadError title={t("errorTitle")} message={list.error.message} onRetry={list.refresh} />
      ) : (
        <Loaded ready={Boolean(list.data)} skeleton={<TableSkeleton columns={columns.slice(0, 6)} />}>
          <div className="b-card b-card--flush">
            <div style={{ display: "flex", flexWrap: "wrap", gap: "12px 16px", alignItems: "flex-end", padding: "12px 20px" }}>
              <div className="b-field" style={{ flex: "0 1 300px" }}>
                <label htmlFor="reg-entity">{t("entity")}</label>
                <select className="b-select" id="reg-entity" value={currentEntity} onChange={(event) => setEntity(event.target.value)}>
                  {entities.map(([slug, name]) => (
                    <option key={slug} value={slug}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="b-field" style={{ flex: "0 1 200px" }}>
                <label htmlFor="reg-type">{t("col.type")}</label>
                <select className="b-select" id="reg-type" value={type} onChange={(event) => setType(event.target.value as typeof type)}>
                  <option value="all">{t("allTypes")}</option>
                  {TYPES.map((id) => (
                    <option key={id} value={id}>
                      {t(`type.${id}`)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="b-field" style={{ flex: "0 1 200px" }}>
                <label htmlFor="reg-status">{t("col.status")}</label>
                <select className="b-select" id="reg-status" value={status} onChange={(event) => setStatus(event.target.value as typeof status)}>
                  <option value="all">{t("allStatuses")}</option>
                  {STATUSES.map((id) => (
                    <option key={id} value={id}>
                      {t(`status.${id}`)}
                    </option>
                  ))}
                </select>
              </div>
              <span className="b-top__spacer" />
              <span className="b-small" style={{ paddingBottom: 10 }}>
                {t("count", { count: ofEntity.length })}
              </span>
            </div>
            {shown.length === 0 ? (
              <div style={{ padding: "0 20px 20px" }}>
                <Empty title={t("emptyTitle")}>{t("emptyBody")}</Empty>
              </div>
            ) : (
              <div className="b-tablewrap">
                <table className="b-table" aria-label={t("tableLabel")}>
                  <thead>
                    <tr>
                      {columns.map((column, index) => (
                        <th key={column} scope="col">
                          {index === columns.length - 1 ? <span className="c-sr">{column}</span> : column}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((row) => {
                      const Icon = TYPE_ICON[row.channel_type];
                      const renewalIn = row.renewal_due_at
                        ? Math.round((new Date(row.renewal_due_at).getTime() - when.now) / DAY)
                        : null;
                      return (
                        <tr key={row.id}>
                          <td>
                            <span className="b-row-gap" style={{ flexWrap: "nowrap" }}>
                              <Icon className="b-icon b-muted" aria-hidden />
                              {t(`type.${row.channel_type}`)}
                            </span>
                          </td>
                          <td>
                            {hasValue(row) ? (
                              <>
                                <Ev>{row.display_value}</Ev>
                                {row.platform ? <div className="b-source">{row.platform}</div> : null}
                              </>
                            ) : (
                              <span className="b-muted">{t("noValue")}</span>
                            )}
                          </td>
                          <td>
                            <span className="b-row-gap">
                              <StatusPill status={row.status} />
                              {row.is_placeholder ? <Pill>{common("demoPlaceholder")}</Pill> : null}
                            </span>
                          </td>
                          <td>
                            {row.owner_name ? (
                              <>
                                {row.owner_name}
                                {row.owner_role ? <div className="b-source">{row.owner_role}</div> : null}
                              </>
                            ) : (
                              <span className="b-muted">{t("toConfirm")}</span>
                            )}
                          </td>
                          <td>
                            {row.source_url ? (
                              <>
                                <a href={row.source_url} target="_blank" rel="noopener noreferrer">
                                  <Ev>{row.source_url.replace(/^https?:\/\//, "").split("/")[0]}</Ev>
                                </a>
                                <div className="b-source">
                                  {row.verified_at
                                    ? t("verifiedOn", { date: longDay(row.verified_at) })
                                    : t("notVerified")}
                                </div>
                              </>
                            ) : (
                              <span className="b-muted">{t("noSource")}</span>
                            )}
                          </td>
                          <td>
                            {row.renewal_due_at ? (
                              <>
                                {longDay(row.renewal_due_at)}
                                {renewalIn !== null && when.now > 0 ? (
                                  <div className="b-source">
                                    {renewalIn >= 0 ? t("recheckIn", { days: renewalIn }) : t("recheckLate")}
                                  </div>
                                ) : null}
                              </>
                            ) : (
                              <span className="b-muted">{t("renewalUnset")}</span>
                            )}
                          </td>
                          <td className="b-num">
                            <Menu.Root>
                              <Menu.Trigger
                                className="b-iconbtn c-iconbtn-sm"
                                aria-label={t("actionsFor", {
                                  channel: hasValue(row) ? row.display_value : t(`type.${row.channel_type}`),
                                })}
                              >
                                <Ellipsis className="b-icon" aria-hidden />
                              </Menu.Trigger>
                              <Menu.Portal container={portal}>
                                <Menu.Positioner className="c-menu-pos" align="end" sideOffset={4}>
                                  <Menu.Popup
                                    data-origin="top-right"
                                    className={(state) =>
                                      cx(
                                        "b-menu t-dropdown",
                                        state.open && state.transitionStatus !== "starting" && "is-open",
                                        state.transitionStatus === "ending" && "is-closing",
                                      )
                                    }
                                  >
                                    <p className="b-menu__label">{t("lifecycle")}</p>
                                    {STATUSES.filter((next) => next !== row.status).map((next) => (
                                      <Menu.Item
                                        key={next}
                                        className="b-menu__item"
                                        onClick={() => void setLifecycle(row, next)}
                                      >
                                        {t(`setStatus.${next}`)}
                                      </Menu.Item>
                                    ))}
                                    <Menu.Item className="b-menu__item" onClick={() => openEdit(row)}>
                                      {t("edit")}
                                    </Menu.Item>
                                  </Menu.Popup>
                                </Menu.Positioner>
                              </Menu.Portal>
                            </Menu.Root>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </Loaded>
      )}

      <div className="b-banner b-banner--info" role="note">
        <Info className="b-icon" aria-hidden />
        <p>{t("verifyNote")}</p>
      </div>

      <div className="b-grid b-grid--2">
        <div className="b-card">
          <div className="b-card__head">
            <h2 className="b-h2">{t("lifecycleTitle")}</h2>
            <span className="b-small">{t("lifecycleHint")}</span>
          </div>
          <dl className="b-kv" style={{ margin: 0, gridTemplateColumns: "minmax(0, 0.5fr) minmax(0, 2fr)", rowGap: 12 }}>
            {STATUSES.map((id) => (
              <div key={id} style={{ display: "contents" }}>
                <dt>
                  <StatusPill status={id} />
                </dt>
                <dd>{t(`lifecycleText.${id}`)}</dd>
              </div>
            ))}
          </dl>
        </div>
        <div className="b-card">
          <div className="b-card__head">
            <h2 className="b-h2">{t("waitingTitle")}</h2>
            <button className="b-btn b-btn--sm" type="button" onClick={exportChecklist} disabled={waiting.length === 0}>
              <Download className="b-icon" aria-hidden />
              {t("exportChecklist")}
            </button>
          </div>
          {waiting.length === 0 ? (
            <p className="b-muted">{t("waitingNone")}</p>
          ) : (
            <div className="b-list">
              {waiting.map((row) => (
                <div key={row.id} className="b-row" style={{ minHeight: 36, padding: "6px 0" }}>
                  <div className="b-row__main">
                    {t(`type.${row.channel_type}`)} {hasValue(row) ? <Ev>{row.display_value}</Ev> : null}
                  </div>
                  <div className="b-row__end">{t(hasValue(row) ? "needsSource" : "needsValue")}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <Modal
        open={draft !== null}
        onOpenChange={(open) => {
          if (!open) setDraft(null);
        }}
        title={draft?.id ? t("editTitle") : t("addTitle")}
        description={rich("formNote")}
      >
        {draft ? (
          <form className="b-stack" onSubmit={save}>
            {draft.id ? null : (
              <div className="b-grid b-grid--2" style={{ gap: 12 }}>
                <div className="b-field">
                  <label htmlFor="reg-f-entity">{t("entity")}</label>
                  <select className="b-select" id="reg-f-entity" value={draft.entity_slug} onChange={(event) => set("entity_slug", event.target.value)}>
                    {entities.map(([slug, name]) => (
                      <option key={slug} value={slug}>
                        {name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="b-field">
                  <label htmlFor="reg-f-type">{t("col.type")}</label>
                  <select className="b-select" id="reg-f-type" value={draft.channel_type} onChange={(event) => set("channel_type", event.target.value as ChannelType)}>
                    {TYPES.map((id) => (
                      <option key={id} value={id}>
                        {t(`type.${id}`)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}
            <div className="b-field">
              <label htmlFor="reg-f-value">{t("col.value")}</label>
              <input
                className="b-input b-mono"
                id="reg-f-value"
                value={draft.value}
                required={!draft.id}
                maxLength={300}
                autoComplete="off"
                spellCheck={false}
                onChange={(event) => set("value", event.target.value)}
              />
            </div>
            <div className="b-grid b-grid--2" style={{ gap: 12 }}>
              <div className="b-field">
                <label htmlFor="reg-f-owner">{t("ownerName")}</label>
                <input className="b-input" id="reg-f-owner" value={draft.owner_name} maxLength={200} onChange={(event) => set("owner_name", event.target.value)} />
              </div>
              <div className="b-field">
                <label htmlFor="reg-f-role">{t("ownerRole")}</label>
                <input className="b-input" id="reg-f-role" value={draft.owner_role} maxLength={200} onChange={(event) => set("owner_role", event.target.value)} />
              </div>
            </div>
            <div className="b-field">
              <label htmlFor="reg-f-source">{t("sourceUrl")}</label>
              <input
                className="b-input b-mono"
                id="reg-f-source"
                type="url"
                value={draft.source_url}
                maxLength={2048}
                placeholder="https://"
                onChange={(event) => set("source_url", event.target.value)}
              />
            </div>
            <div className="b-grid b-grid--2" style={{ gap: 12 }}>
              <div className="b-field">
                <label htmlFor="reg-f-verified">{t("verifiedDate")}</label>
                <input className="b-input" id="reg-f-verified" type="date" value={draft.verified_on} onChange={(event) => set("verified_on", event.target.value)} />
              </div>
              <div className="b-field">
                <label htmlFor="reg-f-renewal">{t("col.renewal")}</label>
                <input className="b-input" id="reg-f-renewal" type="date" value={draft.renewal_on} onChange={(event) => set("renewal_on", event.target.value)} />
              </div>
            </div>
            <div className="b-dialog__foot">
              <button className="b-btn" type="button" onClick={() => setDraft(null)}>
                {common("cancel")}
              </button>
              <button className="b-btn b-btn--primary" type="submit" disabled={busy !== null}>
                {draft.id ? t("saveEdit") : t("saveAdd")}
              </button>
            </div>
          </form>
        ) : null}
      </Modal>
    </div>
  );
}
