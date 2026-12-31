"use client";

import { AtSign, Bell, BellRing, Check, ChevronRight, SmilePlus, NotebookTabs, Package, CalendarClock, CheckCheck, ClipboardPenLine, Loader2, MessageSquare, Paperclip, RefreshCw, UserPlus, AlertTriangle, Megaphone } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { loadNotificationsPage, markFilterRead, markNotificationsRead, reportUnreadMismatch, type Notification } from "@/app/(app)/notifications/actions";
import { Button } from "@/components/ui/button";
import { listTime } from "@/lib/chat";
import { BODY_SAVED_LIMIT, fileLabel, isUnread, notificationLook, projectLabel, showMarkAllRead, wholeMessageShown } from "@/lib/notification-read";
import { previewText } from "@/lib/today";
import { ProjectTag } from "@/components/today/today-parts";
import { actionLabel, byDay, typeLabel } from "@/lib/notify-model";
import { cn } from "@/lib/utils";
import { useNotifications } from "./notifications-provider";

const ICONS: Record<string, typeof Bell> = {
  "task.assigned": UserPlus,
  "task.status": RefreshCw,
  "task.comment": MessageSquare,
  "comment.nudge": BellRing,
  "comment.reaction": SmilePlus,
  "task.due_soon": CalendarClock,
  "task.overdue": AlertTriangle,
  mention: AtSign,
  "daily.new": ClipboardPenLine,
  "daily.reminder": ClipboardPenLine,
  announcement: Megaphone,
  "personal.due": NotebookTabs,
  "material.new": Package,
  "material.status": Package,
  "material.comment": Package,
};

/** A day's heading — the same on the Inbox and Notifications ("Today · Thu 31 Dec"). */
export function DayHeading({ label, as: As = "h2" }: { label: string; as?: "h2" | "h3" }) {
  return <As className="px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground" data-day-heading>{label}</As>;
}

/**
 * The Notifications list. Filters live in the URL (the page's chips); this gets the first page and how
 * many match (`total`), shows "Showing X of Y" and loads more of the same filter.
 */
export function NotificationsList({
  initial,
  nowMs,
  total = initial.length,
  show = null,
  type = null,
  unreadInFilter = initial.filter(isUnread).length,
  empty = "You're all caught up. 🎉",
}: {
  initial: Notification[];
  /** For Today / Yesterday (Malta days). */
  nowMs: number;
  /** How many match the filter (all pages). */
  total?: number;
  show?: string | null;
  type?: string | null;
  /** Unread ones matching the filter (all pages): what its Mark as read marks. */
  unreadInFilter?: number;
  empty?: string;
}) {
  const [items, setItems] = useState(initial);
  const [matching, setMatching] = useState(total);
  const [filterUnread, setFilterUnread] = useState(unreadInFilter);
  const [pending, start] = useTransition();
  const { refresh, count, atLeast } = useNotifications();
  const router = useRouter();
  const filtered = !!(show || type);
  // The badge never shows fewer than the unread items on this screen. If it had fewer, say so in the
  // server logs ("[badges] … page shows N unread, badge had M") so the gap can be traced.
  const onScreen = filtered ? 0 : initial.filter(isUnread).length;
  const badgeAtOpen = useRef(count);
  useEffect(() => {
    if (onScreen > badgeAtOpen.current) {
      atLeast(onScreen);
      void reportUnreadMismatch({ shown: onScreen, badge: badgeAtOpen.current }).catch(() => {});
    }
  }, [onScreen, atLeast]);

  const readLocal = (ids: string[] | "all") => {
    const at = new Date().toISOString();
    setItems((xs) => xs.map((x) => (ids === "all" || ids.includes(x.id) ? { ...x, read_at: x.read_at ?? at } : x)));
  };
  const open = async (n: Notification) => {
    if (!n.read_at) {
      readLocal([n.id]);
      setFilterUnread((c) => Math.max(0, c - 1));
      await markNotificationsRead([n.id]);
      refresh();
    }
    if (n.link) router.push(n.link);
  };

  /** ✓ on a notification whose whole message is already on screen. */
  const markOne = async (n: Notification) => {
    readLocal([n.id]);
    setFilterUnread((c) => Math.max(0, c - 1));
    const res = await markNotificationsRead([n.id]);
    if (!res.ok) {
      setItems((xs) => xs.map((x) => (x.id === n.id ? { ...x, read_at: null } : x)));
      setFilterUnread((c) => c + 1);
      return void toast.error(res.error);
    }
    refresh();
  };

  const loadMore = () =>
    start(async () => {
      const res = await loadNotificationsPage({ show, type, offset: items.length });
      if (!res.ok) return void toast.error(res.error);
      const seen = new Set(items.map((x) => x.id));
      setItems((xs) => [...xs, ...(res.data?.items ?? []).filter((x) => !seen.has(x.id))]);
      setMatching(res.data?.total ?? matching);
    });

  return (
    <div className="grid content-start gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground" data-showing={`${items.length}/${matching}`}>
          Showing <strong className="tabular-nums text-foreground">{items.length}</strong> of <strong className="tabular-nums text-foreground">{matching}</strong>
        </p>
        {filtered
          ? filterUnread > 0 && (
              <Button
                variant="outline"
                disabled={pending}
                onClick={() =>
                  start(async () => {
                    const res = await markFilterRead({ show, type });
                    if (!res.ok) return void toast.error(res.error);
                    readLocal("all");
                    setFilterUnread(0);
                    refresh();
                    router.refresh();
                  })
                }
                data-mark-shown
              >
                <CheckCheck aria-hidden /> Mark {filterUnread} as read (this filter)
              </Button>
            )
          : showMarkAllRead(items, count) && (
              <Button
                variant="outline"
                onClick={() =>
                  start(async () => {
                    const res = await markNotificationsRead("all");
                    if (!res.ok) return void toast.error(res.error);
                    readLocal("all");
                    refresh();
                    router.refresh();
                  })
                }
              >
                <CheckCheck aria-hidden /> Mark all as read
              </Button>
            )}
      </div>
      {items.length === 0 ? (
        <p className="rounded-xl border border-dashed p-10 text-center text-muted-foreground" data-notif-empty>{empty}</p>
      ) : (
        <div className="grid gap-3">
          {byDay(items, nowMs).map((d) => (
            <div key={d.day} className="grid gap-1.5" data-notif-day={d.day}>
              <DayHeading label={d.label} />
              <ul className="divide-y overflow-hidden rounded-xl border bg-card">
                {d.items.map((n) => (
                  <NotificationRow key={n.id} n={n} onOpen={() => open(n)} onRead={() => markOne(n)} />
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
      {items.length < matching && (
        <Button variant="outline" className="h-11 justify-self-center" disabled={pending} onClick={loadMore} data-load-more>
          {pending && <Loader2 className="animate-spin" aria-hidden />} Load {Math.min(40, matching - items.length)} more
        </Button>
      )}
    </div>
  );
}

export function NotificationRow({ n, onOpen, onRead, showState = false }: { n: Notification; onOpen: () => void; onRead: () => void; /** Inbox: say "New" / "Read" in words. */ showState?: boolean }) {
  const Icon = ICONS[n.type] ?? Bell;
  const project = projectLabel(n.title, n.project?.name);
  const bodyRef = useRef<HTMLSpanElement>(null);
  const [clamped, setClamped] = useState(true); // until measured: no ✓
  useEffect(() => {
    const el = bodyRef.current;
    if (!el) {
      setClamped(false);
      return;
    }
    const check = () => setClamped(el.scrollHeight > el.clientHeight + 1);
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, [n.body]);
  const look = notificationLook(n);
  const canTick = look.unread && wholeMessageShown(n, clamped);

  return (
    <li className={cn("flex items-stretch", look.row)} data-unread={look.unread ? "true" : "false"}>
      <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 gap-3 p-4 text-left hover:bg-accent/50">
        <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-full", look.icon)}>
          <Icon className="size-5" aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          {/* 1 what kind · 2 title · 3 project · 4 time · 5 what tapping does */}
          <span className="mb-0.5 flex min-w-0 flex-wrap items-center gap-x-2 text-xs font-medium text-muted-foreground" data-row-type>
            <span className="uppercase tracking-wide">{typeLabel(n.type)}</span>
            {/* The project's colour as a small upright tag (the same as on Today) — round dots mean unread. */}
            {project && <ProjectTag name={project} color={n.project?.color ?? "transparent"} />}
          </span>
          <span className={cn("block", look.title)}>
            {look.unread && <span className="sr-only">Unread: </span>}
            {n.title}
          </span>
          {n.body && (
            <span ref={bodyRef} className="line-clamp-2 break-words text-sm text-muted-foreground">
              {previewText(n.body, BODY_SAVED_LIMIT)}
            </span>
          )}
          <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
            {showState && (look.unread ? <span className="font-semibold text-primary" data-read-state="new">New</span> : <span data-read-state="read">Read</span>)}
            {listTime(n.created_at)}
            {actionLabel(n.type, n.link) && (
              <span className="inline-flex items-center font-medium text-primary" data-row-action>
                {actionLabel(n.type, n.link)} <ChevronRight className="size-3.5" aria-hidden />
              </span>
            )}
            {(n.files ?? 0) + (n.docs ?? 0) > 0 && (
              <span className="inline-flex items-center gap-0.5 font-medium text-foreground/80">
                <Paperclip className="size-3.5" aria-hidden />
                {fileLabel(n)}
              </span>
            )}
          </span>
        </span>
        {look.unread && !canTick && <span className="mt-2 size-2.5 shrink-0 rounded-full bg-primary" role="img" aria-label="Unread — open it to read the rest" />}
      </button>
      {canTick && (
        <button
          type="button"
          onClick={onRead}
          aria-label={`Mark as read: ${n.title}`}
          title="Mark as read"
          className="group flex w-14 shrink-0 items-start justify-center pt-3 hover:bg-accent/50"
        >
          <span className="flex size-9 items-center justify-center rounded-full border-2 border-primary text-primary group-hover:bg-primary group-hover:text-primary-foreground">
            <Check className="size-5" aria-hidden />
          </span>
        </button>
      )}
    </li>
  );
}
