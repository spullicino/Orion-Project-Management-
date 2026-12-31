"use client";

import { AtSign, Bell, CheckCheck, CircleAlert, MessagesSquare } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { markNotificationsRead, type Notification } from "@/app/(app)/notifications/actions";
import { DayHeading, NotificationRow } from "@/components/notifications/notifications-list";
import { useNotifications } from "@/components/notifications/notifications-provider";
import { Button } from "@/components/ui/button";
import { byDay, inboxEmpty } from "@/lib/notify-model";
import { ageText, type InboxAction, type InboxSection } from "@/lib/work";
import { GroupHeading } from "./queue-parts";

/**
 * Inbox: Action required (live decisions — they clear when done, never by reading), then Mentions and
 * Updates (notifications, by day: opening one or ✓ marks it read, the same as on Notifications).
 * The counts at the top are the menu's: decisions = the Inbox badge, unread = the bell, chats = Chats.
 */
export function InboxView({
  actions,
  mentions,
  updates,
  nowMs,
  userId,
  show = null,
  hiddenUnread = [],
  chatUnread = null,
  filtered = false,
  typeLabel = null,
}: {
  actions: InboxAction[];
  mentions: Notification[];
  updates: Notification[];
  nowMs: number;
  userId: string;
  /** One section only (?show=). */
  show?: InboxSection | null;
  /** Unread notifications not listed here (yours, or a decision already under Action required). */
  hiddenUnread?: string[];
  /** Unread chat messages (the Chats badge's number; null: unknown). */
  chatUnread?: number | null;
  /** A type filter is on (the counts say "shown"). */
  filtered?: boolean;
  /** The Type filter's words, for the empty messages ("No mentions in Tasks…"). */
  typeLabel?: string | null;
}) {
  const [items, setItems] = useState({ mentions, updates });
  const [pending, start] = useTransition();
  const { refresh, count: bell } = useNotifications();
  // Marked read on opening: they're not news here, and this keeps the bell's count = what's listed.
  const hiddenKey = hiddenUnread.join(",");
  useEffect(() => {
    if (!hiddenKey) return;
    void markNotificationsRead(hiddenKey.split(",")).then((r) => r.ok && refresh());
  }, [hiddenKey, refresh]);
  const router = useRouter();
  const stamp = () => new Date().toISOString();
  // Action required: "Seen" (opened on this device) is shown in words, but only doing it clears a row.
  const [seen, setSeen] = useState<Set<string>>(new Set());
  useEffect(() => {
    setSeen(readSeen(userId));
  }, [userId]);
  const markSeen = (key: string) => setSeen(writeSeen(userId, key));
  // "Done": ask the server again; the row goes only if the record really is done.
  const [checking, setChecking] = useState<InboxAction | null>(null);
  const [refreshing, startRefresh] = useTransition();
  const asked = useRef(false);
  useEffect(() => {
    if (!checking || refreshing || !asked.current) return;
    asked.current = false;
    if (actions.some((a) => a.key === checking.key)) toast.info(`Not done yet — ${checking.clears.toLowerCase()}. Open it to finish.`);
    else toast.success("Done — it's off your list.");
    setChecking(null);
  }, [actions, checking, refreshing]);
  const checkDone = (a: InboxAction) => {
    setChecking(a);
    asked.current = true;
    startRefresh(() => router.refresh());
  };
  const markLocal = (ids: string[], read: string | null) =>
    setItems((s) => ({
      mentions: s.mentions.map((x) => (ids.includes(x.id) ? { ...x, read_at: read } : x)),
      updates: s.updates.map((x) => (ids.includes(x.id) ? { ...x, read_at: read } : x)),
    }));

  const read = async (ids: string[]) => {
    if (!ids.length) return true;
    markLocal(ids, stamp());
    const res = await markNotificationsRead(ids);
    if (!res.ok) {
      markLocal(ids, null);
      toast.error(res.error);
      return false;
    }
    refresh();
    return true;
  };
  const open = async (n: Notification) => {
    if (!n.read_at) await read([n.id]);
    if (n.link) router.push(n.link);
  };

  const section = (key: "mentions" | "updates", label: string, Icon: typeof Bell) => {
    const empty = inboxEmpty(key, typeLabel);
    const list = items[key];
    const unread = list.filter((n) => !n.read_at).map((n) => n.id);
    return (
      <section aria-labelledby={`inbox-${key}`} data-inbox-section={key} data-unread={unread.length}>
        <GroupHeading id={`inbox-${key}`} label={label} count={list.length} />
        {list.length ? (
          <div className="grid gap-3">
            {byDay(list, nowMs).map((d) => (
              <div key={d.day} className="grid gap-1.5" data-inbox-day={d.day}>
                <DayHeading as="h3" label={d.label} />
                <ul className="divide-y overflow-hidden rounded-xl border bg-card">
                  {d.items.map((n) => (
                    <NotificationRow key={n.id} n={n} showState onOpen={() => void open(n)} onRead={() => void read([n.id])} />
                  ))}
                </ul>
              </div>
            ))}
          </div>
        ) : (
          <p className="flex min-h-11 items-center gap-2 rounded-xl border border-dashed px-4 text-sm text-muted-foreground" data-inbox-empty>
            <Icon className="size-4" aria-hidden /> {empty}
          </p>
        )}
      </section>
    );
  };

  const listed = [...(show === "updates" ? [] : items.mentions), ...(show === "mentions" ? [] : items.updates)];
  const unreadShown = listed.filter((n) => !n.read_at).map((n) => n.id);
  const unreadAll = [...items.mentions, ...items.updates].filter((n) => !n.read_at).length;
  // With "Everything", empty sections are left out (one message if all are); a chosen one always shows.
  const has = { action: actions.length > 0, mentions: mentions.length > 0, updates: updates.length > 0 };
  const visible = (k: "action" | "mentions" | "updates") => (show ? show === k : has[k]);
  const showAction = visible("action");

  return (
    <div className="grid gap-6">
      {/* The same numbers as the menu: decisions (Inbox badge), unread (bell 🔔), chats (Chats badge). */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border bg-card px-4 py-2 text-sm" data-inbox-counts>
        <span data-count-actions={actions.length}>
          <strong className="tabular-nums">{actions.length}</strong> {actions.length === 1 ? "decision" : "decisions"} waiting{filtered && " (shown)"}
        </span>
        <span data-count-unread={filtered ? unreadAll : bell}>
          <strong className="tabular-nums">{filtered ? unreadAll : bell}</strong> unread {filtered ? "shown" : "in the bell 🔔"}
        </span>
        {chatUnread !== null && (
          <Link href="/chats" className="inline-flex min-h-11 items-center gap-1.5 font-medium text-primary hover:underline" data-count-chats={chatUnread}>
            <MessagesSquare className="size-4" aria-hidden /> {chatUnread} unread in Chats
          </Link>
        )}
        {show !== "action" && unreadShown.length > 0 && (
          <Button variant="outline" size="sm" className="ml-auto h-11" disabled={pending} onClick={() => start(async () => void (await read(unreadShown)))} data-mark-shown>
            <CheckCheck aria-hidden /> Mark {unreadShown.length} {show === "mentions" ? "mentions" : show === "updates" ? "updates" : "mentions & updates"} as read
          </Button>
        )}
      </div>
      {showAction && <section aria-labelledby="inbox-action" data-inbox-section="action" data-count={actions.length}>
        <GroupHeading id="inbox-action" label="Action required" count={actions.length} tone={actions.length ? "bad" : undefined} />
        {actions.length ? (
          <ul className="divide-y overflow-hidden rounded-xl border bg-card">
            {actions.map((a) => (
              <li key={a.key} className="grid gap-2 p-4 md:grid-cols-[minmax(0,1fr)_8rem_auto] md:items-center md:gap-3 md:py-2" data-inbox-action={a.type} data-seen={seen.has(a.key) ? "true" : "false"}>
                <div className="flex min-w-0 gap-3">
                  <CircleAlert className="mt-0.5 size-5 shrink-0 text-destructive" aria-hidden />
                  <div className="min-w-0">
                    <Link href={a.href} onClick={() => markSeen(a.key)} className="-my-2.5 line-clamp-2 break-words py-2.5 font-medium hover:underline md:my-0 md:line-clamp-1 md:py-0">
                      {a.title}
                    </Link>
                    <span className="block text-sm text-muted-foreground">
                      <span className={seen.has(a.key) ? "font-medium text-foreground" : "font-semibold text-primary"} data-action-state={seen.has(a.key) ? "seen" : "new"}>
                        {seen.has(a.key) ? "Seen — not done yet" : "New"}
                      </span>
                      {" · "}
                      {[a.detail, a.clears].filter(Boolean).join(" · ")}
                    </span>
                  </div>
                </div>
                <span className="text-sm tabular-nums text-muted-foreground">Waiting {ageText(a.since, nowMs)}</span>
                <div className="grid grid-cols-[1fr_auto] gap-2 md:flex md:justify-self-end">
                  <Button asChild size="sm">
                    <Link href={a.href} onClick={() => markSeen(a.key)}>
                      {a.action}
                    </Link>
                  </Button>
                  <Button size="sm" variant="outline" disabled={refreshing && checking?.key === a.key} onClick={() => checkDone(a)} data-done-check>
                    Done?
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="flex min-h-11 items-center rounded-xl border border-dashed px-4 text-sm text-muted-foreground" data-inbox-empty>{inboxEmpty("action", typeLabel)}</p>
        )}
        {actions.length > 0 && <p className="mt-2 text-xs text-muted-foreground">These stay until they&apos;re done (approved, declined, ordered…) — Mark as read never clears them.</p>}
      </section>}
      {visible("mentions") && section("mentions", "Mentions", AtSign)}
      {visible("updates") && section("updates", "Updates", Bell)}
      {!show && !has.action && !has.mentions && !has.updates && (
        <p className="flex min-h-11 items-center rounded-xl border border-dashed px-4 text-sm text-muted-foreground" data-inbox-empty>{inboxEmpty("all", typeLabel)}</p>
      )}
    </div>
  );
}

const seenKey = (userId: string) => `orion:inbox-seen:${userId}`;
function readSeen(userId: string): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(seenKey(userId)) ?? "[]") as string[]);
  } catch {
    return new Set();
  }
}
function writeSeen(userId: string, key: string): Set<string> {
  const next = readSeen(userId);
  next.add(key);
  try {
    localStorage.setItem(seenKey(userId), JSON.stringify([...next].slice(-300)));
  } catch {
    // Private mode: "Seen" just isn't remembered.
  }
  return next;
}
