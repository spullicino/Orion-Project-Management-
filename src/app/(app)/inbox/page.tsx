import { Settings } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/layout/page-header";
import { InboxView } from "@/components/work/inbox-view";
import { FilterChips, PartialNotice } from "@/components/work/queue-parts";
import { Button } from "@/components/ui/button";
import { requireActiveProfile } from "@/lib/auth/session";
import { loadInboxActions } from "@/lib/data/work";
import { getModuleLevel } from "@/lib/modules";
import { createClient } from "@/lib/supabase/server";
import { inboxSectionOf, inboxTypeOf, INBOX_SECTIONS, INBOX_TYPES, pickInboxSection, pickInboxType } from "@/lib/work";
import { loadNotifications, loadUnreadNotifications, type Notification } from "../notifications/actions";

export const metadata: Metadata = { title: "Inbox" };
const now = () => Date.now();

/**
 * Inbox: what needs my decision (live), then mentions and updates (my notifications), by day.
 * Filters: a section (?show=) and a type (?type=), together. Every unread notification is here, so the
 * unread count matches the bell 🔔; the chats count is the Chats badge's own number.
 */
export default async function InboxPage({ searchParams }: { searchParams: Promise<{ type?: string; show?: string }> }) {
  const [sp, profile, supabase] = await Promise.all([searchParams, requireActiveProfile(), createClient()]);
  const [aftersales, attendance] = await Promise.all([getModuleLevel(profile, "aftersales"), getModuleLevel(profile, "attendance")]);
  const [actions, notes, unreadNotes, chat] = await Promise.all([
    loadInboxActions(supabase, profile, { aftersales, attendance }),
    loadNotifications(),
    loadUnreadNotifications(),
    // The same number as the Chats badge (get_unread_total).
    supabase.rpc("get_unread_total").then((r) => (r.error || r.data == null ? null : Number(r.data))),
  ]);
  // Recent ones, plus every unread one however old.
  const byId = new Map<string, Notification>();
  for (const n of [...(notes.ok ? (notes.data ?? []) : []), ...(unreadNotes.ok ? (unreadNotes.data ?? []) : [])]) byId.set(n.id, n);
  const notifications = [...byId.values()].sort((a, b) => b.created_at.localeCompare(a.created_at));
  const type = pickInboxType(sp.type);
  const show = pickInboxSection(sp.show);
  // What you did yourself (you mentioned yourself, your own post) isn't news to you: left out here
  // (still on the Notifications page).
  const notMine = notifications.filter((n) => !n.actor_id || n.actor_id !== profile.id);
  const mentions = notMine.filter((n) => inboxSectionOf(n.type) === "mentions");
  const updates = notMine.filter((n) => inboxSectionOf(n.type) === "updates");
  // Unread ones not shown here (yours, or a decision already listed live under Action required): marked
  // read when the Inbox opens, so the bell's count is what you see here.
  const hiddenUnread = notifications.filter((n) => !n.read_at && !mentions.includes(n) && !updates.includes(n)).map((n) => n.id);
  const ofType = <T,>(xs: T[], t: (x: T) => string) => (type ? xs.filter((x) => t(x) === type) : xs);
  const count = (k: string) => actions.items.filter((a) => a.type === k).length + [...mentions, ...updates].filter((n) => inboxTypeOf(n.type) === k).length;
  const sectionCount = { action: ofType(actions.items, (a) => a.type).length, mentions: ofType(mentions, (n) => inboxTypeOf(n.type)).length, updates: ofType(updates, (n) => inboxTypeOf(n.type)).length };
  const failed = [...actions.failed, ...(notes.ok ? [] : ["notifications"])];
  const q = (p: { type?: string | null; show?: string | null }) => {
    const u = new URLSearchParams();
    const t = p.type === undefined ? type : p.type;
    const s = p.show === undefined ? show : p.show;
    if (s) u.set("show", s);
    if (t) u.set("type", t);
    return u.size ? `/inbox?${u}` : "/inbox";
  };
  return (
    <>
      <PageHeader
        title="Inbox"
        description="Decisions waiting for you, then mentions and updates. Reading something doesn't tick off a decision — doing it does."
        actions={
          <Button asChild variant="ghost">
            <Link href="/profile#notifications">
              <Settings aria-hidden /> Settings
            </Link>
          </Button>
        }
      />
      <div className="grid gap-2">
        <FilterChips
          label="Show"
          current={show ?? ""}
          items={[
            { key: "", label: "Everything", href: q({ show: null }), count: sectionCount.action + sectionCount.mentions + sectionCount.updates },
            ...INBOX_SECTIONS.map((s) => ({ key: s.key, label: s.label, href: q({ show: s.key }), count: sectionCount[s.key] })),
          ]}
        />
        <FilterChips
          label="Type"
          current={type ?? ""}
          items={[
            { key: "", label: "All", href: q({ type: null }), count: actions.items.length + mentions.length + updates.length },
            ...INBOX_TYPES.filter((t) => count(t.key) > 0 || t.key === type || ["tickets", "tasks", "materials", "attendance", "chats"].includes(t.key)).map((t) => ({
              key: t.key,
              label: t.label,
              href: q({ type: t.key }),
              count: count(t.key),
            })),
          ]}
        />
      </div>
      <PartialNotice failed={failed} />
      <div className="max-w-4xl">
        <InboxView
          key={`${type ?? "all"}:${show ?? "all"}`}
          show={show}
          actions={ofType(actions.items, (a) => a.type)}
          mentions={ofType(mentions, (n) => inboxTypeOf(n.type))}
          updates={ofType(updates, (n) => inboxTypeOf(n.type))}
          hiddenUnread={hiddenUnread}
          chatUnread={chat}
          filtered={!!type}
          nowMs={now()}
          userId={profile.id}
        />
        <p className="mt-6 text-sm text-muted-foreground">
          Older notifications: <Link href="/notifications" className="font-medium text-primary hover:underline">Notifications</Link>
        </p>
      </div>
    </>
  );
}
