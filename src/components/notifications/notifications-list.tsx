"use client";

import { AtSign, Bell, BellRing, Check, SmilePlus, NotebookTabs, Package, CalendarClock, CheckCheck, ClipboardPenLine, Loader2, MessageSquare, Paperclip, RefreshCw, UserPlus, AlertTriangle, Megaphone } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { loadNotifications, markNotificationsRead, reportUnreadMismatch, type Notification } from "@/app/(app)/notifications/actions";
import { Button } from "@/components/ui/button";
import { listTime } from "@/lib/chat";
import { BODY_SAVED_LIMIT, fileLabel, isUnread, notificationLook, projectLabel, showMarkAllRead, wholeMessageShown } from "@/lib/notification-read";
import { previewText } from "@/lib/today";
import { ProjectTag } from "@/components/today/today-parts";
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

export function NotificationsList({ initial }: { initial: Notification[] }) {
  const [items, setItems] = useState(initial);
  const [hasMore, setHasMore] = useState(initial.length >= 40);
  const [pending, start] = useTransition();
  const { refresh, count, atLeast } = useNotifications();
  const router = useRouter();
  // The badge never shows fewer than the unread items on this screen. If it had fewer, say so in the
  // server logs ("[badges] … page shows N unread, badge had M") so the gap can be traced.
  const onScreen = initial.filter(isUnread).length;
  const badgeAtOpen = useRef(count);
  useEffect(() => {
    if (onScreen > badgeAtOpen.current) {
      atLeast(onScreen);
      void reportUnreadMismatch({ shown: onScreen, badge: badgeAtOpen.current }).catch(() => {});
    }
  }, [onScreen, atLeast]);

  const open = async (n: Notification) => {
    if (!n.read_at) {
      setItems((xs) => xs.map((x) => (x.id === n.id ? { ...x, read_at: new Date().toISOString() } : x)));
      await markNotificationsRead([n.id]);
      refresh();
    }
    if (n.link) router.push(n.link);
  };

  /** ✓ on a notification whose whole message is already on screen. */
  const markOne = async (n: Notification) => {
    setItems((xs) => xs.map((x) => (x.id === n.id ? { ...x, read_at: new Date().toISOString() } : x)));
    const res = await markNotificationsRead([n.id]);
    if (!res.ok) {
      setItems((xs) => xs.map((x) => (x.id === n.id ? { ...x, read_at: null } : x)));
      return void toast.error(res.error);
    }
    refresh();
  };

  return (
    <div className="grid content-start gap-3">
      {showMarkAllRead(items, count) && (
        <Button
          variant="outline"
          className="justify-self-start"
          onClick={() =>
            start(async () => {
              const res = await markNotificationsRead("all");
              if (!res.ok) return void toast.error(res.error);
              setItems((xs) => xs.map((x) => ({ ...x, read_at: x.read_at ?? new Date().toISOString() })));
              refresh();
            })
          }
        >
          <CheckCheck aria-hidden /> Mark all as read
        </Button>
      )}
      {items.length === 0 ? (
        <p className="rounded-xl border border-dashed p-10 text-center text-muted-foreground">You&apos;re all caught up. 🎉</p>
      ) : (
        <ul className="divide-y overflow-hidden rounded-xl border bg-card">
          {items.map((n) => (
            <NotificationRow key={n.id} n={n} onOpen={() => open(n)} onRead={() => markOne(n)} />
          ))}
        </ul>
      )}
      {hasMore && (
        <Button
          variant="outline"
          className="justify-self-center"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const res = await loadNotifications(items[items.length - 1]?.created_at);
              if (!res.ok) return void toast.error(res.error);
              setItems((xs) => [...xs, ...(res.data ?? [])]);
              setHasMore((res.data?.length ?? 0) >= 40);
            })
          }
        >
          {pending && <Loader2 className="animate-spin" aria-hidden />} Show older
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
          {project && (
            <span className="mb-0.5 flex min-w-0 text-xs font-medium text-muted-foreground">
              {/* The project's colour as a small upright tag (the same as on Today) — round dots mean unread. */}
              <ProjectTag name={project} color={n.project?.color ?? "transparent"} />
            </span>
          )}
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
