import { Settings } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/layout/page-header";
import { NotificationsList } from "@/components/notifications/notifications-list";
import { Button } from "@/components/ui/button";
import { FilterChips, PartialNotice } from "@/components/work/queue-parts";
import { requireActiveProfile } from "@/lib/auth/session";
import { notificationIndex } from "@/lib/data/notifications";
import { canonicalOf } from "@/lib/list-url";
import { CATEGORIES, categoryLabel, chipVisible, KEPT_DAYS, listHref, NOTIFICATION_SHOWS, notificationFacets, notificationsEmpty, pickCategory, pickNotificationShow } from "@/lib/notify-model";
import { createClient } from "@/lib/supabase/server";
import { loadNotificationsPage } from "./actions";

export const metadata: Metadata = { title: "Notifications" };
const now = () => Date.now();

/**
 * Every notification (kept 90 days), newest first, by day. Filters in the URL: ?show= (Unread, Action
 * required, Mentions) and ?type= (the same categories as the Inbox and Profile). Chip counts come from one
 * index of all of them, so each is exactly what tapping it lists.
 */
export default async function NotificationsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [sp] = await Promise.all([searchParams, requireActiveProfile()]);
  const show = pickNotificationShow(typeof sp.show === "string" ? sp.show : null);
  const type = pickCategory(typeof sp.type === "string" ? sp.type : null);
  const q = (p: { show?: string | null; type?: string | null }) => listHref("/notifications", { show: p.show === undefined ? show : p.show, type: p.type === undefined ? type : p.type });
  if (canonicalOf("/notifications", sp) !== q({})) redirect(q({}));

  const supabase = await createClient();
  const [index, first] = await Promise.all([notificationIndex(supabase), loadNotificationsPage({ show, type, offset: 0 })]);
  const f = notificationFacets(index.rows, show, type);
  const unreadInFilter = f.shown.filter((r) => !r.read_at).length;
  const failed = [...(index.error ? ["notification counts"] : []), ...(first.ok ? [] : ["notifications"])];
  return (
    <>
      <PageHeader
        title="Notifications"
        description={`Every notification from the last ${KEPT_DAYS} days, newest first — one per event, so a request with three updates is here three times. Decisions still open are in the Inbox, once each.`}
        actions={
          <Button asChild variant="ghost">
            <Link href="/profile#notifications">
              <Settings aria-hidden /> Settings
            </Link>
          </Button>
        }
      />
      <div className="grid max-w-3xl gap-2">
        <FilterChips
          label="Show"
          current={show ?? ""}
          items={[
            { key: "", label: "All", href: q({ show: null }), count: f.everything },
            ...NOTIFICATION_SHOWS.filter((s) => chipVisible(f.shows[s.key], show === s.key)).map((s) => ({ key: s.key, label: s.label, href: q({ show: s.key }), count: f.shows[s.key] })),
          ]}
        />
        <FilterChips
          label="Type"
          current={type ?? ""}
          items={[
            { key: "", label: "All types", href: q({ type: null }), count: f.allTypes },
            ...CATEGORIES.filter((c) => chipVisible(f.categories[c.key], type === c.key)).map((c) => ({ key: c.key, label: c.label, href: q({ type: c.key }), count: f.categories[c.key] })),
          ]}
        />
      </div>
      <PartialNotice failed={failed} />
      <div className="max-w-3xl">
        <NotificationsList
          key={q({})}
          initial={first.ok ? (first.data?.items ?? []) : []}
          total={first.ok ? (first.data?.total ?? 0) : 0}
          show={show}
          type={type}
          unreadInFilter={unreadInFilter}
          empty={notificationsEmpty(show, type ? categoryLabel(type) : null)}
          nowMs={now()}
        />
      </div>
    </>
  );
}
