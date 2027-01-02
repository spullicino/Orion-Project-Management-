import { Settings } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/layout/page-header";
import { InboxView } from "@/components/work/inbox-view";
import { FilterChips, PartialNotice } from "@/components/work/queue-parts";
import { Button } from "@/components/ui/button";
import { requireActiveProfile } from "@/lib/auth/session";
import { loadInboxActions } from "@/lib/data/work";
import { getModuleLevel } from "@/lib/modules";
import { createClient } from "@/lib/supabase/server";
import { canonicalOf } from "@/lib/list-url";
import { categoryLabel, chipVisible, facets, INBOX_DAYS, KEPT_DAYS, listHref, shortDate } from "@/lib/notify-model";
import { inboxSectionOf, inboxTypeOf, INBOX_SECTIONS, INBOX_TYPES, pickInboxSection, pickInboxType, type InboxSection, type InboxType } from "@/lib/work";
import { loadInboxNotifications, type Notification } from "../notifications/actions";

export const metadata: Metadata = { title: "Inbox" };
const now = () => Date.now();

/**
 * Inbox: what needs my decision (live), then mentions and updates (my notifications), by day.
 * Filters: a section (?show=) and a type (?type=), together; both chip rows count from the same rows.
 * Window: the last 7 days plus every unread notification, so the unread count matches the bell 🔔;
 * the chats count is the Chats badge's own number.
 */
export default async function InboxPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [sp, profile, supabase] = await Promise.all([searchParams, requireActiveProfile(), createClient()]);
  const type = pickInboxType(typeof sp.type === "string" ? sp.type : undefined);
  const show = pickInboxSection(typeof sp.show === "string" ? sp.show : undefined);
  const q = (p: { type?: string | null; show?: string | null }) => listHref("/inbox", { show: p.show === undefined ? show : p.show, type: p.type === undefined ? type : p.type });
  // One URL per view: unknown, empty, repeated or extra filters go (e.g. ?type=bogus → /inbox).
  if (canonicalOf("/inbox", sp) !== q({})) redirect(q({}));

  const nowMs = now();
  const [aftersales, attendance, crm] = await Promise.all([getModuleLevel(profile, "aftersales"), getModuleLevel(profile, "attendance"), getModuleLevel(profile, "crm")]);
  const [actions, notes, chat, total] = await Promise.all([
    // CRM too: discount and quote approvals (24B, 25B).
    loadInboxActions(supabase, profile, { aftersales, attendance, crm }),
    // The last 7 days, plus every unread one however old.
    loadInboxNotifications(nowMs),
    // The same number as the Chats badge (get_unread_total).
    supabase.rpc("get_unread_total").then((r) => (r.error || r.data == null ? null : Number(r.data))),
    supabase.from("notifications").select("id", { count: "exact", head: true }).then((r) => r.count ?? null),
  ]);
  const notifications = notes.ok ? (notes.data ?? []) : [];
  // What you did yourself (you mentioned yourself, your own post) isn't news to you: left out here
  // (still on the Notifications page).
  const mine = (n: Notification) => !!n.actor_id && n.actor_id === profile.id;
  const listed = notifications.filter((n) => !mine(n) && inboxSectionOf(n.type) !== null);
  // Unread ones not shown here (yours, or a decision already listed live under Action required): marked
  // read when the Inbox opens, so the bell's count is what you see here.
  const hiddenUnread = notifications.filter((n) => !n.read_at && !listed.includes(n)).map((n) => n.id);

  // Both chip rows from the same rows: each count is what tapping it lists, whatever else is chosen.
  type Row = { section: InboxSection; cat: InboxType; action?: (typeof actions.items)[number]; note?: Notification };
  const rows: Row[] = [
    ...actions.items.map((a) => ({ section: "action" as const, cat: a.type, action: a })),
    ...listed.map((n) => ({ section: inboxSectionOf(n.type)!, cat: inboxTypeOf(n.type, n.link), note: n })),
  ];
  const f = facets(rows, { shows: INBOX_SECTIONS.map((s) => ({ key: s.key, test: (r: Row) => r.section === s.key })), cat: (r) => r.cat, show, category: type });
  const inType = type ? rows.filter((r) => r.cat === type) : rows;
  const of = (k: InboxSection) => inType.filter((r) => r.section === k);
  const failed = [...actions.failed, ...(notes.ok ? [] : ["notifications"])];

  // Why Notifications has more: every notification there; here each is listed once or explained.
  const covered = notifications.filter((n) => !mine(n) && inboxSectionOf(n.type) === null).length;
  const yours = notifications.filter(mine).length;
  const older = total === null ? null : Math.max(0, total - notifications.length);
  const since = shortDate(nowMs - INBOX_DAYS * 86_400_000);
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
            { key: "", label: "Everything", href: q({ show: null }), count: f.everything },
            ...INBOX_SECTIONS.filter((s) => chipVisible(f.shows[s.key], show === s.key)).map((s) => ({ key: s.key, label: s.label, href: q({ show: s.key }), count: f.shows[s.key] })),
          ]}
        />
        <FilterChips
          label="Type"
          current={type ?? ""}
          items={[
            { key: "", label: "All", href: q({ type: null }), count: f.allTypes },
            ...INBOX_TYPES.filter((t) => chipVisible(f.categories[t.key], t.key === type)).map((t) => ({ key: t.key, label: t.label, href: q({ type: t.key }), count: f.categories[t.key] })),
          ]}
        />
      </div>
      <PartialNotice failed={failed} />
      <div className="max-w-4xl">
        <p className="mb-3 text-sm text-muted-foreground" data-inbox-window>
          Decisions: everything still open. Mentions and updates: the last {INBOX_DAYS} days (since {since}), plus anything still unread.
        </p>
        <InboxView
          key={`${type ?? "all"}:${show ?? "all"}`}
          show={show}
          typeLabel={type ? categoryLabel(type) : null}
          actions={of("action").map((r) => r.action!)}
          mentions={of("mentions").map((r) => r.note!)}
          updates={of("updates").map((r) => r.note!)}
          hiddenUnread={hiddenUnread}
          chatUnread={chat}
          filtered={!!type}
          nowMs={nowMs}
          userId={profile.id}
        />
        <details className="mt-6 rounded-xl border bg-card px-4 py-2 text-sm" data-inbox-explain>
          <summary className="flex min-h-11 cursor-pointer items-center font-medium">Why Notifications shows more</summary>
          <ul className="grid gap-1 pb-2 text-muted-foreground">
            <li>
              <Link href="/notifications" className="font-medium text-primary hover:underline">Notifications</Link> lists every notification you got in the last {KEPT_DAYS} days{total !== null && <> — <strong className="text-foreground" data-explain-total={total}>{total}</strong></>}, one per event: a material request with three updates is there three times.
            </li>
            <li>
              Here: <strong className="text-foreground">{listed.length}</strong> mentions and updates from the last {INBOX_DAYS} days or still unread
              {covered > 0 && <>; <strong className="text-foreground" data-explain-covered={covered}>{covered}</strong> about decisions are shown once, as their live row under Action required (one row per request)</>}
              {yours > 0 && <>; <strong className="text-foreground">{yours}</strong> you caused yourself are left out</>}
              {older !== null && older > 0 && <>; <strong className="text-foreground" data-explain-older={older}>{older}</strong> older and already read stay on Notifications</>}.
            </li>
          </ul>
        </details>
      </div>
    </>
  );
}
