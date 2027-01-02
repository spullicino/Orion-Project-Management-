"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { refreshBadges } from "@/app/(app)/badge-actions";
import { mergeBadges, recallBadges, rememberBadges } from "@/lib/badges";
import { Logo } from "@/components/brand/logo";
import { useUnread } from "@/components/chat/unread-provider";
import { useNotifications } from "@/components/notifications/notifications-provider";
import { UserAvatar } from "@/components/ui/avatar";
import { ROLE_LABEL } from "@/lib/auth/roles";
import { cn, fullName } from "@/lib/utils";
import type { Profile } from "@/types/database";
import { activeHref, badgeText, createActions, railLabel, SIDEBAR_COOKIE, sidebarGroups, type NavItem } from "./nav-items";
import { CreateMenu } from "./create-menu";
import { CountBadge, LaterTag } from "./bottom-tabs";
import { SyncIndicator } from "@/components/sync/sync-centre";
import { RefreshButton } from "@/components/pwa/refresh";
import { SearchButton } from "./search";

export type Badges = { newRequests: number; ticketCount: number; punchedIn: boolean; inboxActions: number; workOverdue: number; tendersToDecide: number; followUpsDue: number; dataQuality: number };
/** The CRM badges (24E), null = not known this time. */
export type CrmCounts = { tendersToDecide: number | null; followUpsDue: number | null; dataQuality: number | null };
const NO_CRM: CrmCounts = { tendersToDecide: null, followUpsDue: null, dataQuality: null };

/** What an item's badge counts, from data the app already loads (0: no badge). */
function badgeFor(href: string, badges: Badges, notifications: number, unread: number): { count: number; label: string } | null {
  if (href === "/notifications") return { count: notifications, label: "unread notifications" };
  if (href === "/chats") return { count: unread, label: "unread messages" };
  if (href === "/materials") return { count: badges.newRequests, label: "new material requests" };
  if (href === "/aftersales") return { count: badges.ticketCount, label: "tickets for you" };
  if (href === "/inbox") return { count: badges.inboxActions, label: "decisions waiting for you" };
  if (href === "/work") return { count: badges.workOverdue, label: "overdue" };
  if (href === "/tenders") return { count: badges.tendersToDecide, label: "tenders to decide" };
  if (href === "/crm/follow-ups") return { count: badges.followUpsDue, label: "follow-ups overdue or due today" };
  if (href === "/crm/data-quality") return { count: badges.dataQuality, label: "clients to fix" };
  return null;
}

/** "3", or "9+" — short enough to sit on an icon's corner in the collapsed menu. */
export const miniCount = (n: number) => (n > 9 ? "9+" : String(Math.floor(n)));

/** A count badge beside the name; when collapsed, a small count bubble on the icon's corner. */
export function ItemBadge({ href, badges, notifications, unread, collapsed }: { href: string; badges: Badges; notifications: number; unread: number; collapsed: boolean }) {
  if (href === "/attendance")
    return badges.punchedIn ? (
      <span role="img" aria-label="punched in" title="You're punched in" className={cn("size-2.5 shrink-0 rounded-full bg-emerald-500", collapsed && "absolute -right-1 -top-0.5 size-3 ring-2 ring-card")} />
    ) : null;
  const b = badgeFor(href, badges, notifications, unread);
  if (!b || !badgeText(b.count)) return null;
  if (collapsed)
    return (
      <span role="img" aria-label={`${b.count} ${b.label}`} data-badge={href} className="absolute -right-2.5 -top-2 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-bold leading-none text-white ring-2 ring-card">
        {miniCount(b.count)}
      </span>
    );
  return <CountBadge count={b.count} label={b.label} />;
}

function NavLink({ item, active, badges, notifications, unread, collapsed, source, onGo }: { item: NavItem; active: boolean; badges: Badges; notifications: number; unread: number; collapsed: boolean; source?: string; onGo?: (e: React.MouseEvent) => void }) {
  const Icon = item.icon;
  const b = badgeFor(item.href, badges, notifications, unread);
  const count = b && badgeText(b.count) ? ` (${badgeText(b.count)})` : "";
  return (
    <Link
      href={item.href}
      onClick={onGo}
      aria-current={active ? "page" : undefined}
      title={collapsed ? item.label + count : undefined}
      data-count={b ? b.count : undefined}
      data-badge-source={item.href === "/notifications" ? source : undefined}
      className={cn(
        "relative flex h-11 items-center gap-3 rounded-lg text-sm font-medium transition-colors",
        // Keyboard focus: a ring with a gap. Current page: tinted background, bold and a bar on the left.
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card",
        // Collapsed: icons only — but on wide screens there's room for a short name under each (Prompt 15B).
        collapsed ? "justify-center px-0 2xl:h-auto 2xl:min-h-14 2xl:flex-col 2xl:gap-1 2xl:py-1.5" : "px-3",
        item.later && !active && "opacity-70",
        active
          ? "bg-primary/10 font-semibold text-primary before:absolute before:inset-y-2 before:left-0 before:w-1 before:rounded-full before:bg-primary"
          : "text-muted-foreground hover:bg-accent hover:text-foreground",
      )}
    >
      <span className="relative flex shrink-0">
        <Icon className="size-5" aria-hidden />
        {collapsed && <ItemBadge href={item.href} badges={badges} notifications={notifications} unread={unread} collapsed />}
      </span>
      {collapsed ? (
        <>
          <span className="sr-only">{item.label}</span>
          <span aria-hidden className="hidden max-w-full hyphens-auto break-words px-1 text-center text-xs leading-tight 2xl:block" data-rail-label>
            {railLabel(item.label)}
          </span>
        </>
      ) : (
        <span className="min-w-0 flex-1 truncate">{item.label}</span>
      )}
      {!collapsed && item.later && <LaterTag />}
      {!collapsed && <ItemBadge href={item.href} badges={badges} notifications={notifications} unread={unread} collapsed={false} />}
    </Link>
  );
}

/** The one lit menu item: the page being opened (while it loads), otherwise the current page's. */
export function litHref(pathname: string, hrefs: string[], going: { href: string; from: string } | null) {
  if (going && going.from === pathname && hrefs.includes(going.href)) return going.href;
  return activeHref(pathname, hrefs);
}

/** A menu link that kept focus from before a page change (and isn't the current page) loses it. */
export function releaseStaleFocus(menu: Pick<HTMLElement, "contains"> | null, focused: Element | null) {
  if (!menu || !focused || !menu.contains(focused)) return false;
  if (focused.tagName !== "A" || focused.getAttribute("aria-current") === "page") return false;
  (focused as HTMLElement).blur();
  return true;
}

export function Sidebar({
  profile,
  avatarUrl,
  newRequests = null,
  aftersales = false,
  attendance = false,
  crm = false,
  ticketCount = null,
  punchedIn = null,
  inboxActions = null,
  workOverdue = null,
  crmCounts = NO_CRM,
  tenderCreate = false,
  initialCollapsed = false,
}: {
  profile: Profile;
  avatarUrl: string | null;
  /** Counts from the server; null = not known this time (the badge keeps what it shows). */
  newRequests?: number | null;
  /** Can use the Aftersales module. */
  aftersales?: boolean;
  /** Can use Time & Attendance. */
  attendance?: boolean;
  /** The CRM module (database update 0076): true/level, "manager" for CRM managers. */
  crm?: boolean | "viewer" | "agent" | "manager";
  ticketCount?: number | null;
  punchedIn?: boolean | null;
  inboxActions?: number | null;
  workOverdue?: number | null;
  crmCounts?: CrmCounts;
  tenderCreate?: boolean;
  /** From the cookie: the menu was collapsed last time on this device. */
  initialCollapsed?: boolean;
}) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  const crmManager = crm === "manager";
  const groups = sidebarGroups({ role: profile.role, aftersales, attendance, crm: !!crm, crmManager });
  // While a clicked page loads, only it is lit (not it and the page you're leaving).
  const [going, setGoing] = useState<{ href: string; from: string } | null>(null);
  const current = litHref(pathname, groups.flatMap((g) => g.items.map((i) => i.href)), going);
  // Once a page arrives the click is spent (so Back to the page it was clicked on doesn't relight it).
  // eslint-disable-next-line react-hooks/set-state-in-effect -- the router moved: forget the pending click
  useEffect(() => setGoing(null), [pathname]);
  // A page that never arrives (offline, an error) doesn't keep its item lit.
  useEffect(() => {
    if (!going) return;
    const t = setTimeout(() => setGoing(null), 8000);
    return () => clearTimeout(t);
  }, [going]);
  const { count: notifications, source: notificationsSource, refresh: refreshNotifications } = useNotifications();
  const { unread, refresh: refreshUnread } = useUnread();
  const asideRef = useRef<HTMLElement>(null);
  const navRef = useRef<HTMLElement>(null);
  // The lit item is always in view: a short window opened on a CRM page scrolls the menu to it (24E).
  useEffect(() => {
    const lit = navRef.current?.querySelector<HTMLElement>('[aria-current="page"]');
    const nav = navRef.current;
    if (!lit || !nav) return;
    const a = lit.getBoundingClientRect();
    const b = nav.getBoundingClientRect();
    if (a.top < b.top || a.bottom > b.bottom) lit.scrollIntoView({ block: "center" });
  }, [current, collapsed]);
  // One highlighted item only: after Back/Forward the link you clicked before still had keyboard
  // focus, and its focus ring looked like a second current page. Let go of it when the page changes.
  useEffect(() => {
    const restore = () => releaseStaleFocus(asideRef.current, document.activeElement);
    restore();
    window.addEventListener("pageshow", restore);
    return () => window.removeEventListener("pageshow", restore);
  }, [pathname]);
  // The layout is rendered once, when the app opens: Next doesn't re-render it as you move between
  // pages, so its counts went stale (and Notifications/Chats only moved on a live update). Ask again
  // on open, on every page change and on coming back to the window — at most every 10 seconds, and
  // only on computers (on phones this menu is hidden; the phone badges are left as they were).
  // Only a proven number replaces a count; an unknown (failed or empty answer) keeps what is shown.
  const [live, setLive] = useState<Badges>(() => mergeBadges<Badges>({ newRequests: 0, ticketCount: 0, punchedIn: false, inboxActions: 0, workOverdue: 0, tendersToDecide: 0, followUpsDue: 0, dataQuality: 0 }, { newRequests, ticketCount, punchedIn, inboxActions, workOverdue, ...crmCounts }));
  const { tendersToDecide, followUpsDue, dataQuality } = crmCounts;
  // eslint-disable-next-line react-hooks/set-state-in-effect -- newer proven counts from the server (Refresh) replace ours
  useEffect(() => setLive((shown) => mergeBadges(shown, { newRequests, ticketCount, punchedIn, inboxActions, workOverdue, tendersToDecide, followUpsDue, dataQuality })), [newRequests, ticketCount, punchedIn, inboxActions, workOverdue, tendersToDecide, followUpsDue, dataQuality]);
  // Unknown from the server after a reload: the last proven counts in this tab; proven ones are saved.
  useEffect(() => {
    const m = recallBadges(profile.id);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sessionStorage is only readable after mount
    setLive((shown) => mergeBadges(shown, { newRequests: newRequests ?? (m.newRequests as number | undefined), ticketCount: ticketCount ?? (m.ticketCount as number | undefined), punchedIn: punchedIn ?? (m.punchedIn as boolean | undefined), inboxActions: inboxActions ?? (m.inboxActions as number | undefined), workOverdue: workOverdue ?? (m.workOverdue as number | undefined), tendersToDecide: tendersToDecide ?? (m.tendersToDecide as number | undefined), followUpsDue: followUpsDue ?? (m.followUpsDue as number | undefined), dataQuality: dataQuality ?? (m.dataQuality as number | undefined) }));
    // Only on mount: later props are merged by the effect above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile.id]);
  useEffect(() => rememberBadges(profile.id, live), [profile.id, live]);
  const last = useRef(0);
  const shownNow = useRef({ ...live, notifications, unread });
  useEffect(() => {
    shownNow.current = { ...live, notifications, unread };
  }, [live, notifications, unread]);
  useEffect(() => {
    const check = async () => {
      if (!window.matchMedia("(min-width: 768px)").matches || Date.now() - last.current < 10_000) return;
      last.current = Date.now();
      const shown = shownNow.current;
      const res = await refreshBadges(shown).catch(() => null);
      if (!res?.ok || !res.data) return;
      const c = res.data;
      setLive((now) => mergeBadges(now, { newRequests: c.newRequests, ticketCount: c.ticketCount, punchedIn: c.punchedIn, inboxActions: c.inboxActions, workOverdue: c.workOverdue, tendersToDecide: c.tendersToDecide, followUpsDue: c.followUpsDue, dataQuality: c.dataQuality }));
      // Notifications and Chats live in their providers: they ask again and take only a proven number.
      if (c.notifications !== null && c.notifications !== shown.notifications) refreshNotifications();
      if (c.unread !== null && c.unread !== shown.unread) refreshUnread();
    };
    void check();
    const onFocus = () => void check();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [pathname, refreshNotifications, refreshUnread]);
  const badges = live;
  // Basic users with nothing to create get no button (not a dead one).
  const creates = createActions({ role: profile.role, aftersales, attendance, crm: !!crm, tenderCreate }, { pathname, desktop: true });

  function toggle() {
    const next = !collapsed;
    setCollapsed(next);
    document.cookie = `${SIDEBAR_COOKIE}=${next ? "collapsed" : "open"}; path=/; max-age=31536000; samesite=lax`;
  }

  return (
    <aside ref={asideRef} className={cn("sticky top-0 hidden h-dvh shrink-0 flex-col border-r bg-card md:flex", collapsed ? "w-[4.5rem] 2xl:w-28" : "w-64")}>
      <div className={cn("shrink-0 py-4", collapsed ? "px-2" : "px-5")}>
        <div className={cn("flex gap-1", collapsed ? "flex-col items-center" : "items-center justify-between")}>
          <Link href="/home" aria-label="Orion Projects home" className="flex rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <Logo showText={!collapsed} />
          </Link>
          {/* Sync Centre: only while something is waiting or there's no connection. */}
          <SyncIndicator className={cn("hover:bg-accent", !collapsed && "ml-auto")} />
          <button
            type="button"
            onClick={toggle}
            aria-expanded={!collapsed}
            aria-label={collapsed ? "Expand menu" : "Collapse menu"}
            title={collapsed ? "Expand menu" : "Collapse menu"}
            className={cn(
              "flex size-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            )}
          >
            {collapsed ? <PanelLeftOpen className="size-5" aria-hidden /> : <PanelLeftClose className="size-5" aria-hidden />}
          </button>
        </div>
        {/* Actions, not places: Create, Search and Refresh. */}
        {creates.length > 0 && (
          <div className={cn("mt-3", collapsed && "flex justify-center")}>
            <CreateMenu actions={creates} collapsed={collapsed} />
          </div>
        )}
        <div className={cn("mt-2 flex gap-1", collapsed ? "flex-col items-center" : "items-center")}>
          <div className={collapsed ? "" : "min-w-0 flex-1"}>
            <SearchButton withLabel={!collapsed} />
          </div>
          <RefreshButton className="shrink-0 hover:bg-accent" />
        </div>
      </div>
      {/* Scrolls on its own when the window is shorter than the menu (logo and name stay put). */}
      <nav ref={navRef} aria-label="Main" className={cn("flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain pb-2 [&>*]:shrink-0", collapsed ? "px-2" : "px-3")}>
        {groups.map((g, n) => (
          <div key={g.key} role="group" aria-labelledby={`nav-group-${g.key}`} className={cn("flex flex-col gap-0.5", n > 0 && "mt-3")}>
            <p id={`nav-group-${g.key}`} className={collapsed ? "sr-only" : "px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/80"}>
              {g.label}
            </p>
            {collapsed && n > 0 && <div className="mx-2 mb-2 h-px bg-border" aria-hidden />}
            {g.items.map((item) => (
              <NavLink
                key={item.href}
                item={item}
                active={item.href === current}
                badges={badges}
                notifications={notifications}
                unread={unread}
                collapsed={collapsed}
                source={notificationsSource}
                onGo={(e) => {
                  // A new tab / window (Ctrl, ⌘, Shift, middle click) doesn't leave this page.
                  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                  setGoing({ href: item.href, from: pathname });
                }}
              />
            ))}
          </div>
        ))}
      </nav>
      <div className={cn("shrink-0 border-t", collapsed ? "p-2" : "p-3")}>
        <Link
          href="/profile"
          title={collapsed ? `${fullName(profile)} · ${ROLE_LABEL[profile.role]} — Profile` : "Profile: your account, notifications and sign out"}
          aria-label={`Profile — ${fullName(profile)}, ${ROLE_LABEL[profile.role]}`}
          aria-current={pathname === "/profile" ? "page" : undefined}
          className={cn("flex items-center gap-3 rounded-lg p-2 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", collapsed && "justify-center")}
        >
          <UserAvatar person={profile} src={avatarUrl} />
          {!collapsed && (
            <span className="min-w-0">
              <span className="block truncate text-sm font-medium">{fullName(profile)}</span>
              <span className="block text-xs text-muted-foreground">{ROLE_LABEL[profile.role]}</span>
            </span>
          )}
        </Link>
      </div>
    </aside>
  );
}
