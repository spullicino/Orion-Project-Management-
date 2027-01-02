"use client";

import { ChevronRight, Menu, Plus } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { refreshBadges } from "@/app/(app)/badge-actions";
import { mergeBadges } from "@/lib/badges";
import { UnreadBadge, useUnread } from "@/components/chat/unread-provider";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import type { AppRole } from "@/types/database";
import type { CrmCounts } from "./sidebar";
import { activeHref, createActions, createGroups, moreGroups, phoneActiveTab, phoneTabs, type Access, type NavItem, badgeText } from "./nav-items";

/**
 * Phone bottom bar (hidden on computers): Today · Projects · + Create · Aftersales (or Schedule) · More.
 * Opaque, 64 px tall plus the phone's safe area; pages leave room for it (see the app layout).
 */
/** What needs you in More (red): the sum of the red counts inside it. What's new never counts. */
export function moreCount(c: { unread: number; newRequests: number; showsMaterials: boolean; inboxActions: number; workOverdue: number; tendersToDecide?: number; followUpsDue?: number; dataQuality?: number }) {
  return c.unread + (c.showsMaterials ? c.newRequests : 0) + c.inboxActions + c.workOverdue + (c.tendersToDecide ?? 0) + (c.followUpsDue ?? 0) + (c.dataQuality ?? 0);
}

type PhoneBadges = { newRequests: number; ticketCount: number; punchedIn: boolean; inboxActions: number; workOverdue: number; tendersToDecide: number; followUpsDue: number; dataQuality: number };

export function BottomTabs({
  role,
  newRequests: newRequestsProp = 0,
  aftersales = false,
  attendance = false,
  crm = false,
  punchedIn: punchedInProp = false,
  ticketCount: ticketCountProp = 0,
  inboxActions: inboxActionsProp = 0,
  workOverdue: workOverdueProp = 0,
  crmCounts = { tendersToDecide: null, followUpsDue: null, dataQuality: null },
}: {
  role: AppRole;
  /** New material requests (managers): shown on Material requests in More. */
  newRequests?: number;
  aftersales?: boolean;
  attendance?: boolean;
  crm?: boolean | "viewer" | "agent" | "manager";
  /** Green dot on Time & Attendance (in More) while I'm punched in. */
  punchedIn?: boolean;
  /** Open tickets assigned to me + open ones nobody has. */
  ticketCount?: number;
  /** Inbox: decisions waiting for me (Action required). */
  inboxActions?: number;
  /** My Work: my overdue rows. */
  workOverdue?: number;
  /** CRM badges (24E): tenders to decide, follow-ups due, clients to fix. */
  crmCounts?: CrmCounts;
}) {
  const pathname = usePathname();
  // Phones: the counts are asked for again as you move between pages and come back to the app (at
  // most every 10 s) — the layout's first numbers would otherwise stay until a reload. Only a proven
  // number replaces one (an unknown keeps what is shown), the same rule as the computer menu.
  const { tendersToDecide: tProp, followUpsDue: fProp, dataQuality: dProp } = crmCounts;
  const initial: PhoneBadges = { newRequests: newRequestsProp, ticketCount: ticketCountProp, punchedIn: punchedInProp, inboxActions: inboxActionsProp, workOverdue: workOverdueProp, tendersToDecide: tProp ?? 0, followUpsDue: fProp ?? 0, dataQuality: dProp ?? 0 };
  const [live, setLive] = useState<PhoneBadges>(initial);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- newer counts from the server (Refresh) replace ours
  useEffect(() => setLive((shown) => mergeBadges(shown, { newRequests: newRequestsProp, ticketCount: ticketCountProp, punchedIn: punchedInProp, inboxActions: inboxActionsProp, workOverdue: workOverdueProp, tendersToDecide: tProp, followUpsDue: fProp, dataQuality: dProp })), [newRequestsProp, ticketCountProp, punchedInProp, inboxActionsProp, workOverdueProp, tProp, fProp, dProp]);
  const last = useRef(0);
  useEffect(() => {
    const check = async () => {
      if (window.matchMedia("(min-width: 768px)").matches || Date.now() - last.current < 10_000) return;
      last.current = Date.now();
      const res = await refreshBadges().catch(() => null);
      if (!res?.ok || !res.data) return;
      const c = res.data;
      setLive((now) => mergeBadges(now, { newRequests: c.newRequests, ticketCount: c.ticketCount, punchedIn: c.punchedIn, inboxActions: c.inboxActions, workOverdue: c.workOverdue, tendersToDecide: c.tendersToDecide, followUpsDue: c.followUpsDue, dataQuality: c.dataQuality }));
    };
    void check();
    const onShow = () => document.visibilityState === "visible" && void check();
    document.addEventListener("visibilitychange", onShow);
    return () => document.removeEventListener("visibilitychange", onShow);
  }, [pathname]);
  const { newRequests, ticketCount, punchedIn, inboxActions, workOverdue, tendersToDecide, followUpsDue, dataQuality } = live;
  const access: Access = { role, aftersales, attendance, crm: !!crm, crmManager: crm === "manager" };
  const tabs = phoneTabs(access);
  const groups = moreGroups(access);
  const more = groups.flatMap((g) => g.items);
  const [sheet, setSheet] = useState<"create" | "more" | null>(null);
  const { unread } = useUnread();
  const showsMaterials = more.some((i) => i.href === "/materials");
  // More is "open" when you're on one of its pages (not on a tab's).
  // The one lit item in More (Admin → Activity / Audit log light Admin, which opens them).
  const moreCurrent = activeHref(pathname, more.map((i) => i.href)) ?? (pathname.startsWith("/admin/") ? "/admin" : undefined);
  const lit = phoneActiveTab(pathname, access);
  const onMorePage = lit === "more";

  const tabClass = (active: boolean) =>
    cn(
      "flex h-16 w-full flex-col items-center justify-center gap-1 px-0.5 text-xs font-medium leading-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
      active ? "text-primary" : "text-muted-foreground",
    );

  return (
    <>
      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-40 border-t bg-card pb-safe md:hidden">
        <ul className="grid" style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}>
          {tabs.map((t) => {
            if (t.key === "create")
              return (
                <li key={t.key}>
                  <button type="button" onClick={() => setSheet("create")} className={tabClass(false)} aria-haspopup="dialog">
                    <span className="flex size-8 items-center justify-center rounded-full bg-primary text-primary-foreground">
                      <Plus className="size-5" aria-hidden />
                    </span>
                    <span>{t.label}</span>
                  </button>
                </li>
              );
            if (t.key === "more")
              return (
                <li key={t.key}>
                  <button type="button" onClick={() => setSheet("more")} className={tabClass(onMorePage)} aria-haspopup="dialog">
                    <span className="relative flex h-8 items-center">
                      <Menu className={cn("size-6", onMorePage && "stroke-[2.4]")} aria-hidden />
                      <CountBadge count={moreCount({ unread, newRequests, showsMaterials, inboxActions, workOverdue, tendersToDecide: more.some((i) => i.href === "/tenders") ? tendersToDecide : 0, followUpsDue: more.some((i) => i.href === "/crm/follow-ups") ? followUpsDue : 0, dataQuality: more.some((i) => i.href === "/crm/data-quality") ? dataQuality : 0 })} label="things in More that need you" className="absolute -right-3 top-0" data-more-count />
                    </span>
                    <span>{t.label}</span>
                  </button>
                </li>
              );
            const active = lit === t.key;
            const Icon = t.icon!;
            return (
              <li key={t.key}>
                <Link href={t.href!} aria-current={active ? "page" : undefined} className={tabClass(active)}>
                  <span className="relative flex h-8 items-center">
                    <Icon className={cn("size-6", active && "stroke-[2.4]")} aria-hidden />
                    {t.key === "aftersales" && <CountBadge count={ticketCount} label="tickets for you" className="absolute -right-3 top-0" />}
                  </span>
                  <span>{t.label}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <Sheet open={sheet === "create"} onOpenChange={(o) => setSheet(o ? "create" : null)}>
        <SheetContent title="Create" description="Start something new" className="h-auto max-h-[85dvh] md:hidden">
          <div className="overflow-y-auto overscroll-contain px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-2">
            <h2 className="px-1 pb-2 text-lg font-semibold">Create</h2>
            <div className="grid gap-3">
            {createGroups(createActions(access, { pathname })).map((g) => (
            <section key={g.key} aria-labelledby={`create-sheet-${g.key}`} data-create-group={g.key}>
            <h3 id={`create-sheet-${g.key}`} className="px-1 pb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {g.label}
            </h3>
            <ul className="grid gap-2">
              {g.actions.map(({ key, label, description, href, icon: Icon }) => (
                <li key={key}>
                  <Link href={href} onClick={() => setSheet(null)} className="flex min-h-14 items-center gap-3 rounded-xl border bg-card px-4 py-3 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                      <Icon className="size-5" aria-hidden />
                    </span>
                    <span className="grid flex-1">
                      <span className="font-medium">{label}</span>
                      <span className="text-sm text-muted-foreground">{description}</span>
                    </span>
                    <ChevronRight className="size-5 text-muted-foreground" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
            </section>
            ))}
            </div>
          </div>
        </SheetContent>
      </Sheet>

      <Sheet open={sheet === "more"} onOpenChange={(o) => setSheet(o ? "more" : null)}>
        <SheetContent title="More" description="Everything else in the app" className="h-auto max-h-[85dvh] md:hidden">
          <div className="overflow-y-auto overscroll-contain px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-2">
            <h2 className="px-1 pb-2 text-lg font-semibold">More</h2>
            <div className="grid gap-3">
              {groups.map((g) => (
                <section key={g.key} aria-labelledby={`more-${g.key}`} data-more-group={g.key}>
                  <h3 id={`more-${g.key}`} className="px-3 pb-1 pt-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    {g.label}
                  </h3>
                  <ul className={cn("grid gap-1", (g.key === "crm" || g.key === "crmsetup") && "rounded-xl border bg-muted/30 p-1")}>
                    {g.items.map((item) => (
                      <li key={item.href}>
                        <MoreLink item={item} active={item.href === moreCurrent} onGo={() => setSheet(null)} newRequests={newRequests} punchedIn={punchedIn} inboxActions={inboxActions} workOverdue={workOverdue} crm={{ tendersToDecide, followUpsDue, dataQuality }} />
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}

function MoreLink({ item, active, onGo, newRequests, punchedIn, inboxActions, workOverdue, crm }: { item: NavItem; active: boolean; onGo: () => void; newRequests: number; punchedIn: boolean; inboxActions: number; workOverdue: number; crm: { tendersToDecide: number; followUpsDue: number; dataQuality: number } }) {
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      onClick={onGo}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex min-h-12 items-center gap-3 rounded-xl px-3 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        active ? "bg-primary/10 text-primary" : "hover:bg-accent",
        item.later && !active && "opacity-70",
      )}
    >
      <Icon className={cn("size-5 shrink-0", active ? "text-primary" : "text-muted-foreground")} aria-hidden />
      <span className="grid flex-1">
        <span className="font-medium">{item.label}</span>
        {item.description && <span className="text-sm text-muted-foreground">{item.description}</span>}
      </span>
      {item.href === "/chats" && <UnreadBadge />}
      {item.href === "/materials" && <CountBadge count={newRequests} label="new material requests" />}
      {item.href === "/inbox" && <CountBadge count={inboxActions} label="decisions waiting for you" />}
      {item.href === "/work" && <CountBadge count={workOverdue} label="overdue" />}
      {item.href === "/tenders" && <CountBadge count={crm.tendersToDecide} label="tenders to decide" />}
      {item.href === "/crm/follow-ups" && <CountBadge count={crm.followUpsDue} label="follow-ups overdue or due today" />}
      {item.href === "/crm/data-quality" && <CountBadge count={crm.dataQuality} label="clients to fix" />}
      {item.later && <LaterTag />}
      {item.href === "/attendance" && punchedIn && <span className="size-2.5 rounded-full bg-success" role="img" aria-label="punched in" />}
    </Link>
  );
}

/** "Later": a place that isn't built yet (Quotes). */
export function LaterTag() {
  return <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">Later</span>;
}

/** Red number bubble, like the chat badge. */
export function CountBadge({ count, label, className = "", ...rest }: { count: number; label: string; className?: string } & { [k: `data-${string}`]: unknown }) {
  const text = badgeText(count);
  if (!text) return null;
  return (
    <span {...rest} data-count={count} className={`inline-flex min-w-5 shrink-0 items-center justify-center rounded-full bg-destructive px-1.5 text-[11px] font-bold leading-5 text-white ${className}`} aria-label={`${count} ${label}`}>
      {text}
    </span>
  );
}
