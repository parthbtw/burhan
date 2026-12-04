"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Dialog } from "@base-ui/react/dialog";
import { Menu } from "@base-ui/react/menu";
import {
  BookCheck,
  Check,
  ChevronDown,
  ClipboardCheck,
  Database,
  FolderSearch,
  Inbox,
  LayoutDashboard,
  Megaphone,
  Menu as MenuIcon,
  Radar,
  ScanEye,
  Search,
  Send,
  SlidersHorizontal,
  Stamp,
  X,
  type LucideIcon,
} from "lucide-react";
import { BurhanLogo } from "@/components/shared/logo";
import { ApiError, apiSend, useLive } from "@/lib/client/api";
import type { AlertRecord, DemoUser, KpisResponse, Signal, TakedownRequest } from "@/lib/contracts";
import { DAY, cx } from "./format";
import { useNow, useT } from "./hooks";
import { canOpen, homeFor, personaLabel, type Role } from "./roles";
import { PortalContext, ToastProvider, useToast } from "./ui";
import { ViewerContext } from "./viewer";

type NavItem =
  | { kind: "group"; key: string }
  | {
      kind: "link";
      key: string;
      href: string;
      icon: LucideIcon;
      count?: number | null;
      disabled?: boolean;
    };

const LAST_PATH = "burhan_last_path:";

function remember(personaId: string, path: string) {
  try {
    window.sessionStorage.setItem(LAST_PATH + personaId, path);
  } catch {
    // Private browsing: the switch still works, it just lands on the role's home screen.
  }
}

function recall(personaId: string): string | null {
  try {
    return window.sessionStorage.getItem(LAST_PATH + personaId);
  } catch {
    return null;
  }
}

// The numbers beside the navigation items, fetched through the role's own scoped routes.
function useNavCounts(role: Role) {
  const analyst = role === "analyst" || role === "admin";
  const now = useNow(60_000);
  const signals = useLive<{ signals: Signal[]; total: number }>(
    analyst ? "/api/command/signals?limit=500" : null,
  );
  const kpis = useLive<KpisResponse>(analyst ? "/api/command/kpis" : null);
  const alerts = useLive<{ alerts: AlertRecord[] }>(role === "comms" ? "/api/command/alerts" : null);
  const requests = useLive<{ requests: TakedownRequest[] }>(
    role === "partner" ? "/api/partner/requests?status=open" : null,
  );
  return {
    inbox:
      signals.data && now > 0
        ? signals.data.signals.filter((row) => now - new Date(row.created_at).getTime() < DAY).length
        : null,
    takedowns: kpis.data ? kpis.data.pending_takedowns : null,
    alerts: alerts.data
      ? alerts.data.alerts.filter((row) => row.status === "draft" || row.status === "approved").length
      : null,
    requests: requests.data ? requests.data.requests.length : null,
  };
}

function navFor(role: Role, counts: ReturnType<typeof useNavCounts>): NavItem[] {
  if (role === "partner") {
    return [
      { kind: "link", key: "requests", href: "/command/partner", icon: Inbox, count: counts.requests },
    ];
  }
  if (role === "legal") {
    return [
      { kind: "link", key: "approvals", href: "#", icon: ClipboardCheck, disabled: true },
      { kind: "link", key: "cases", href: "/command/cases", icon: FolderSearch },
    ];
  }
  if (role === "comms") {
    return [
      { kind: "link", key: "alerts", href: "/command/alerts", icon: Megaphone, count: counts.alerts },
      { kind: "link", key: "cases", href: "/command/cases", icon: FolderSearch },
    ];
  }
  return [
    { kind: "link", key: "overview", href: "/command", icon: LayoutDashboard },
    { kind: "link", key: "inbox", href: "/command/inbox", icon: Inbox, count: counts.inbox },
    { kind: "link", key: "cases", href: "/command/cases", icon: FolderSearch },
    { kind: "link", key: "investigate", href: "/command/investigate", icon: Radar },
    { kind: "group", key: "respond" },
    { kind: "link", key: "takedowns", href: "/command/takedowns", icon: Send, count: counts.takedowns },
    { kind: "link", key: "alerts", href: "/command/alerts", icon: Megaphone },
    { kind: "group", key: "prevent" },
    { kind: "link", key: "lookalikes", href: "/command/lookalikes", icon: ScanEye },
    { kind: "link", key: "registry", href: "/command/registry", icon: BookCheck },
    { kind: "link", key: "seals", href: "/command/seals", icon: Stamp },
    { kind: "group", key: "reference" },
    { kind: "link", key: "data", href: "/command/data", icon: Database },
    { kind: "link", key: "demo", href: "/command/demo", icon: SlidersHorizontal },
  ];
}

function activeKey(items: NavItem[], pathname: string): string | null {
  let best: { key: string; length: number } | null = null;
  for (const item of items) {
    if (item.kind !== "link" || item.disabled) continue;
    const match =
      item.href === "/command"
        ? pathname === "/command"
        : pathname === item.href || pathname.startsWith(`${item.href}/`);
    if (match && (!best || item.href.length > best.length)) {
      best = { key: item.key, length: item.href.length };
    }
  }
  return best?.key ?? null;
}

function NavList({
  items,
  current,
  label,
  onNavigate,
}: {
  items: NavItem[];
  current: string | null;
  label: string;
  onNavigate?: () => void;
}) {
  const { t } = useT("shell");
  return (
    <nav className="b-nav" aria-label={label}>
      {items.map((item) => {
        if (item.kind === "group") {
          return (
            <div key={item.key} className="b-nav__group">
              {t(`group.${item.key}`)}
            </div>
          );
        }
        const Icon = item.icon;
        if (item.disabled) {
          return (
            <span key={item.key} className="b-nav__item is-disabled" aria-disabled="true">
              <Icon className="b-icon" aria-hidden />
              {t(`nav.${item.key}`)}
              <span className="b-pill b-pill--plain" style={{ marginInlineStart: "auto" }}>
                {t("p1Short")}
              </span>
            </span>
          );
        }
        const active = item.key === current;
        return (
          <Link
            key={item.key}
            href={item.href}
            className={cx("b-nav__item", active && "is-active")}
            aria-current={active ? "page" : undefined}
            onClick={onNavigate}
          >
            <Icon className="b-icon" aria-hidden />
            {t(`nav.${item.key}`)}
            {item.count !== undefined && item.count !== null ? (
              <span className="b-nav__count">{item.count}</span>
            ) : null}
          </Link>
        );
      })}
    </nav>
  );
}

function ShellFrame({
  viewer,
  personas,
  portal,
  children,
}: {
  viewer: DemoUser;
  personas: DemoUser[];
  portal: HTMLElement | null;
  children: ReactNode;
}) {
  const { t } = useT("shell");
  const role = viewer.role as Role;
  const pathname = usePathname();
  const router = useRouter();
  const toast = useToast();
  const counts = useNavCounts(role);
  const items = navFor(role, counts);
  const current = activeKey(items, pathname);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [query, setQuery] = useState("");

  const sectionTitle = current ? t(`nav.${current}`) : t("brand");

  // "View as" is a demo switch. The server sets the cookie; a full reload then lets the
  // server-side guards and the scoped APIs answer for the new persona.
  async function switchTo(id: string) {
    if (id === viewer.id || switching) return;
    setSwitching(true);
    try {
      const result = await apiSend<{ current: DemoUser }>("/api/demo/view-as", {
        demo_user_id: id,
      });
      const nextRole = result.current.role as Role;
      remember(viewer.id, pathname);
      const inPartnerArea = pathname.startsWith("/command/partner");
      let target = pathname;
      if (nextRole === "partner") {
        target = "/command/partner";
      } else if (inPartnerArea || !canOpen(nextRole, pathname)) {
        const remembered = recall(id);
        target =
          remembered && canOpen(nextRole, remembered) && !remembered.startsWith("/command/partner")
            ? remembered
            : homeFor(nextRole);
      }
      window.location.assign(target);
    } catch (caught) {
      setSwitching(false);
      toast(caught instanceof ApiError ? caught.message : t("switchFailed"), "error");
    }
  }

  function search(event: FormEvent) {
    event.preventDefault();
    const text = query.trim();
    const base = role === "partner" ? "/command/partner" : "/command/cases";
    router.push(text ? `${base}?q=${encodeURIComponent(text)}` : base);
  }

  const personaName = personaLabel({ ...viewer, role });

  return (
    <>
      <a className="b-btn c-skip" href="#command-main">
        {t("skip")}
      </a>
      <aside className="b-side c-noprint">
        <div className="b-brandrow">
          <BurhanLogo /> {t("brand")}
        </div>
        <NavList items={items} current={current} label={t("navLabel")} />
      </aside>

      <div className="b-main">
        <header className="b-top">
          <button
            className="b-iconbtn c-hide-desk"
            type="button"
            aria-label={t("openMenu")}
            onClick={() => setDrawerOpen(true)}
          >
            <MenuIcon className="b-icon" aria-hidden />
          </button>
          <p className="b-h3 c-hide-desk">{sectionTitle}</p>
          <form className="b-search c-search c-hide-phone" role="search" onSubmit={search}>
            <Search className="b-icon" aria-hidden />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t(role === "partner" ? "searchPartner" : "search")}
              aria-label={t(role === "partner" ? "searchPartner" : "search")}
            />
          </form>
          <span className="b-top__spacer" />
          <span className="b-demo c-hide-phone">{t("demoBadge")}</span>
          <span className="b-demo c-hide-desk">{t("demoBadgeShort")}</span>

          <Menu.Root>
            <Menu.Trigger className="b-persona c-hide-phone" disabled={switching}>
              <span className="b-avatar">{viewer.initials}</span>
              {t("viewAs", { name: personaName })}
              <ChevronDown className="b-icon" aria-hidden />
            </Menu.Trigger>
            <Menu.Portal container={portal}>
              <Menu.Positioner className="c-menu-pos" align="end" sideOffset={6}>
                <Menu.Popup
                  data-origin="top-right"
                  style={{ width: 300 }}
                  className={(state) =>
                    cx(
                      "b-menu t-dropdown",
                      state.open && state.transitionStatus !== "starting" && "is-open",
                      state.transitionStatus === "ending" && "is-closing",
                    )
                  }
                >
                  <Menu.RadioGroup
                    value={viewer.id}
                    onValueChange={(value) => void switchTo(String(value))}
                    aria-label={t("viewAsLabel")}
                  >
                    {personas.map((persona) => (
                      <Menu.RadioItem
                        key={persona.id}
                        value={persona.id}
                        className={cx("b-menu__item", persona.id === viewer.id && "is-active")}
                      >
                        <span className="b-avatar">{persona.initials}</span>
                        <span style={{ flex: "1 1 auto", minWidth: 0 }}>
                          {personaLabel({ ...persona, role: persona.role as Role })}
                        </span>
                        <Menu.RadioItemIndicator>
                          <Check className="b-icon" aria-hidden />
                        </Menu.RadioItemIndicator>
                      </Menu.RadioItem>
                    ))}
                  </Menu.RadioGroup>
                  <p className="b-small" style={{ padding: "6px 10px 4px" }}>
                    {t("viewAsNoteLong")}
                  </p>
                </Menu.Popup>
              </Menu.Positioner>
            </Menu.Portal>
          </Menu.Root>
        </header>

        <section className="b-sheet" id="command-main">
          {children}
        </section>
      </div>

      {/* Phone menu (design C32): navigation on top, the View as chooser at the bottom. */}
      <Dialog.Root open={drawerOpen} onOpenChange={(next) => setDrawerOpen(next)}>
        <Dialog.Portal container={portal}>
          <Dialog.Backdrop className="b-scrim c-scrim" />
          <Dialog.Popup
            aria-label={t("menu")}
            className={(state) =>
              cx(
                "c-drawer t-modal",
                state.open && state.transitionStatus !== "starting" && "is-open",
                state.transitionStatus === "ending" && "is-closing",
              )
            }
          >
            <div
              className="b-spread"
              style={{ flex: "none", minHeight: 52, padding: "4px 4px 4px 16px" }}
            >
              <Dialog.Title className="b-brandrow" style={{ margin: 0, padding: 0 }}>
                <BurhanLogo /> {t("brand")}
              </Dialog.Title>
              <Dialog.Close className="b-iconbtn" aria-label={t("closeMenu")}>
                <X className="b-icon" aria-hidden />
              </Dialog.Close>
            </div>
            <div className="c-drawer__nav">
              <NavList
                items={items}
                current={current}
                label={t("navLabel")}
                onNavigate={() => setDrawerOpen(false)}
              />
            </div>
            <div className="c-drawer__persona">
              <p className="b-menu__label" id="c-drawer-viewas">
                {t("viewAsLabel")}
              </p>
              <div
                role="group"
                aria-labelledby="c-drawer-viewas"
                style={{ display: "flex", flexDirection: "column" }}
              >
                {personas.map((persona) => {
                  const active = persona.id === viewer.id;
                  return (
                    <button
                      key={persona.id}
                      type="button"
                      className={cx("b-menu__item", active && "is-active")}
                      aria-pressed={active}
                      disabled={switching}
                      onClick={() => void switchTo(persona.id)}
                    >
                      <span className="b-avatar">{persona.initials}</span>
                      <span style={{ flex: "1 1 auto", minWidth: 0 }}>
                        {personaLabel({ ...persona, role: persona.role as Role })}
                      </span>
                      {active ? <Check className="b-icon" aria-hidden /> : null}
                    </button>
                  );
                })}
              </div>
              <p className="b-small" style={{ padding: "6px 10px 0" }}>
                {t("viewAsNote")}
              </p>
            </div>
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}

// The framed sheet (DESIGN.md section 4): tinted sidebar and 48px top bar around one white sheet.
// Command is English-first, so the root stays left-to-right whatever language Verify is in.
export function CommandShell({
  viewer,
  personas,
  fontClass,
  children,
}: {
  viewer: DemoUser;
  personas: DemoUser[];
  fontClass: string;
  children: ReactNode;
}) {
  const [portal, setPortal] = useState<HTMLElement | null>(null);
  return (
    <ViewerContext.Provider value={viewer}>
      <PortalContext.Provider value={portal}>
        <div className={cx("b-root b-app c-shell", fontClass)} dir="ltr" lang="en">
          <ToastProvider>
            <ShellFrame viewer={viewer} personas={personas} portal={portal}>
              {children}
            </ShellFrame>
          </ToastProvider>
          <div ref={setPortal} />
        </div>
      </PortalContext.Provider>
    </ViewerContext.Provider>
  );
}
