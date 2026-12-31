"use client";

import { AtSign, Bell, CheckCheck, CircleAlert } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { markNotificationsRead, type Notification } from "@/app/(app)/notifications/actions";
import { NotificationRow } from "@/components/notifications/notifications-list";
import { useNotifications } from "@/components/notifications/notifications-provider";
import { Button } from "@/components/ui/button";
import { ageText, type InboxAction } from "@/lib/work";
import { GroupHeading } from "./queue-parts";

/**
 * Inbox: Action required (live decisions — they clear when done, never by reading), then Mentions and
 * Updates (notifications: opening one or ✓ marks it read, the same as on Notifications).
 */
export function InboxView({ actions, mentions, updates, nowMs, userId }: { actions: InboxAction[]; mentions: Notification[]; updates: Notification[]; nowMs: number; userId: string }) {
  const [items, setItems] = useState({ mentions, updates });
  const [pending, start] = useTransition();
  const { refresh } = useNotifications();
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

  const section = (key: "mentions" | "updates", label: string, Icon: typeof Bell, empty: string) => {
    const list = items[key];
    const unread = list.filter((n) => !n.read_at).map((n) => n.id);
    return (
      <section aria-labelledby={`inbox-${key}`} data-inbox-section={key} data-unread={unread.length}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <GroupHeading id={`inbox-${key}`} label={label} count={list.length} />
          {unread.length > 1 && (
            <Button variant="ghost" size="sm" className="mb-2" disabled={pending} onClick={() => start(async () => void (await read(unread)))}>
              <CheckCheck aria-hidden /> Mark {unread.length} as read
            </Button>
          )}
        </div>
        {list.length ? (
          <ul className="divide-y overflow-hidden rounded-xl border bg-card">
            {list.map((n) => (
              <NotificationRow key={n.id} n={n} showState onOpen={() => void open(n)} onRead={() => void read([n.id])} />
            ))}
          </ul>
        ) : (
          <p className="flex min-h-11 items-center gap-2 rounded-xl border border-dashed px-4 text-sm text-muted-foreground">
            <Icon className="size-4" aria-hidden /> {empty}
          </p>
        )}
      </section>
    );
  };

  return (
    <div className="grid gap-6">
      <section aria-labelledby="inbox-action" data-inbox-section="action" data-count={actions.length}>
        <GroupHeading id="inbox-action" label="Action required" count={actions.length} tone={actions.length ? "bad" : undefined} />
        {actions.length ? (
          <ul className="divide-y overflow-hidden rounded-xl border bg-card">
            {actions.map((a) => (
              <li key={a.key} className="grid gap-2 p-4 md:grid-cols-[minmax(0,1fr)_8rem_auto] md:items-center md:gap-3 md:py-2" data-inbox-action={a.type} data-seen={seen.has(a.key) ? "true" : "false"}>
                <div className="flex min-w-0 gap-3">
                  <CircleAlert className="mt-0.5 size-5 shrink-0 text-destructive" aria-hidden />
                  <div className="min-w-0">
                    <Link href={a.href} onClick={() => markSeen(a.key)} className="-my-2 line-clamp-2 break-words py-2 font-medium hover:underline md:my-0 md:line-clamp-1 md:py-0">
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
          <p className="flex min-h-11 items-center rounded-xl border border-dashed px-4 text-sm text-muted-foreground">Nothing waiting for your decision. 👍</p>
        )}
      </section>
      {section("mentions", "Mentions", AtSign, "No one has mentioned you lately.")}
      {section("updates", "Updates", Bell, "No updates.")}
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
