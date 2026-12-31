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
import { inboxSectionOf, inboxTypeOf, INBOX_TYPES, pickInboxType } from "@/lib/work";
import { loadNotifications } from "../notifications/actions";

export const metadata: Metadata = { title: "Inbox" };
const now = () => Date.now();

/** Inbox: what needs my decision (live), then mentions and updates (my notifications). */
export default async function InboxPage({ searchParams }: { searchParams: Promise<{ type?: string }> }) {
  const [sp, profile, supabase] = await Promise.all([searchParams, requireActiveProfile(), createClient()]);
  const [aftersales, attendance] = await Promise.all([getModuleLevel(profile, "aftersales"), getModuleLevel(profile, "attendance")]);
  const [actions, notes] = await Promise.all([loadInboxActions(supabase, profile, { aftersales, attendance }), loadNotifications()]);
  const notifications = notes.ok ? (notes.data ?? []) : [];
  const type = pickInboxType(sp.type);
  // What you did yourself (you mentioned yourself, your own post) isn't news to you: left out here
  // (still on the Notifications page).
  const notMine = notifications.filter((n) => !n.actor_id || n.actor_id !== profile.id);
  const mentions = notMine.filter((n) => inboxSectionOf(n.type) === "mentions");
  const updates = notMine.filter((n) => inboxSectionOf(n.type) === "updates");
  const ofType = <T,>(xs: T[], t: (x: T) => string) => (type ? xs.filter((x) => t(x) === type) : xs);
  const count = (k: string) => actions.items.filter((a) => a.type === k).length + [...mentions, ...updates].filter((n) => inboxTypeOf(n.type) === k).length;
  const failed = [...actions.failed, ...(notes.ok ? [] : ["notifications"])];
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
      <FilterChips
        label="Type"
        current={type ?? ""}
        items={[
          { key: "", label: "All", href: "/inbox", count: actions.items.length + mentions.length + updates.length },
          ...INBOX_TYPES.filter((t) => count(t.key) > 0 || t.key === type).map((t) => ({ key: t.key, label: t.label, href: `/inbox?type=${t.key}`, count: count(t.key) })),
        ]}
      />
      <PartialNotice failed={failed} />
      <div className="max-w-4xl">
        <InboxView
          key={type ?? "all"}
          actions={ofType(actions.items, (a) => a.type)}
          mentions={ofType(mentions, (n) => inboxTypeOf(n.type))}
          updates={ofType(updates, (n) => inboxTypeOf(n.type))}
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
