import { MarkupProvider } from "@/components/markup/markup";
import { UnreadProvider } from "@/components/chat/unread-provider";
import { InstallPrompt, OfflineBanner, OfflineWarmup } from "@/components/pwa/app-helpers";
import { NotificationsProvider } from "@/components/notifications/notifications-provider";
import { ActivityPing } from "@/components/activity-ping";
import { AnnouncementGate } from "@/components/announcement-gate";
import { PullToRefresh, UpdateBanner } from "@/components/pwa/refresh";
import { BottomTabs } from "@/components/layout/bottom-tabs";
import { MobileHeader } from "@/components/layout/mobile-header";
import { TopBanner } from "@/components/layout/top-banner";
import { loadMyBanner } from "@/lib/data/banner";
import { getModuleLevel } from "@/lib/modules";
import { loadBadgeCounts } from "@/lib/data/badges";
import { SearchDialog } from "@/components/layout/search";
import { Sidebar } from "@/components/layout/sidebar";
import { AppMain } from "@/components/layout/app-main";
import { SIDEBAR_COOKIE } from "@/components/layout/nav-items";
import { cookies } from "next/headers";
import { OutboxProvider } from "@/components/diary/outbox-provider";
import { OutboxPanel } from "@/components/sync/sync-centre";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { LimitedSidebar, LimitedTabs, NoOfflineSaving } from "@/components/access/limited-nav";
import { ACCOUNT_KIND_LABEL, accountKind, isStaff, LIMITED_HOME, limitedPathAllowed, NO_OFFLINE_META, PATH_HEADER } from "@/lib/access/account";
import { requireAccount } from "@/lib/auth/session";
import { resolveAvatarUrls } from "@/lib/storage";
import { createClient } from "@/lib/supabase/server";

/** Shell for every signed-in, approved screen. Pending/deactivated users are sent to /pending. */
export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const profile = await requireAccount();
  const supabase = await createClient();
  if (!isStaff(profile)) {
    // Tender-only / external accounts: only Tenders, Notifications, Profile and Help open. Any other address
    // goes to Tenders (each page also refuses them, and the database gives them nothing of Orion).
    const path = (await headers()).get(PATH_HEADER);
    if (path && !limitedPathAllowed(path)) redirect(LIMITED_HOME);
    const { count } = await supabase.from("notifications").select("id", { count: "exact", head: true }).eq("user_id", profile.id).is("read_at", null);
    const name = `${profile.first_name} ${profile.last_name}`.trim() || profile.email;
    return (
      <NotificationsProvider userId={profile.id} initial={count ?? null}>
        {/* The service worker never saves these pages on the device. */}
        <meta name={NO_OFFLINE_META.name} content={NO_OFFLINE_META.content} />
        <NoOfflineSaving />
        <div className="flex min-h-dvh" data-limited-shell={accountKind(profile)}>
          <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-card focus:p-3 focus:shadow">
            Skip to content
          </a>
          <LimitedSidebar name={name} kindLabel={ACCOUNT_KIND_LABEL[accountKind(profile)]} />
          <div className="flex min-w-0 flex-1 flex-col">
            <AppMain>{children}</AppMain>
          </div>
          <LimitedTabs />
        </div>
      </NotificationsProvider>
    );
  }
  const [[avatarUrl], banner, aftersales, attendance, crm, badges] = await Promise.all([
    resolveAvatarUrls(supabase, [profile.avatar_url]),
    loadMyBanner(supabase),
    getModuleLevel(profile, "aftersales"),
    getModuleLevel(profile, "attendance"),
    getModuleLevel(profile, "crm"),
    // Every badge (sidebar, phone tabs and More) from one loader — the sidebar refreshes the same counts later.
    loadBadgeCounts(supabase, profile, "layout"),
  ]);
  const { unread, notifications: notifCount, newRequests, ticketCount, punchedIn, inboxActions, workOverdue, tendersToDecide, followUpsDue, dataQuality } = badges;
  const crmCounts = { tendersToDecide, followUpsDue, dataQuality };
  // + Create → Tender (24E): administrators, or anyone with a tender.create grant (the database decides again).
  const tenderCreate = crm ? await supabase.rpc("tender_inbox_rights").then((r) => !r.error && !!(r.data as { create?: boolean } | null)?.create, () => false) : false;

  return (
    <OutboxProvider userId={profile.id}>
      <MarkupProvider>
      <UnreadProvider userId={profile.id} initial={unread}>
      <NotificationsProvider userId={profile.id} initial={notifCount}>
        <div className="flex min-h-dvh">
          <a
            href="#main"
            className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-card focus:p-3 focus:shadow"
          >
            Skip to content
          </a>
          <Sidebar profile={profile} avatarUrl={avatarUrl} newRequests={newRequests} aftersales={!!aftersales} attendance={!!attendance} crm={crm ?? false} crmCounts={crmCounts} tenderCreate={tenderCreate} ticketCount={ticketCount} punchedIn={punchedIn} inboxActions={inboxActions} workOverdue={workOverdue} initialCollapsed={(await cookies()).get(SIDEBAR_COOKIE)?.value === "collapsed"} />
          <div className="flex min-w-0 flex-1 flex-col">
            <MobileHeader profile={profile} avatarUrl={avatarUrl} />
            <TopBanner initial={banner} />
            <OfflineBanner />
            <AppMain>
              <OutboxPanel compact />
              {children}
            </AppMain>
          </div>
          <BottomTabs role={profile.role} newRequests={newRequests ?? 0} aftersales={!!aftersales} attendance={!!attendance} crm={crm ?? false} crmCounts={crmCounts} punchedIn={punchedIn ?? false} ticketCount={ticketCount ?? 0} inboxActions={inboxActions ?? 0} workOverdue={workOverdue ?? 0} />
          <InstallPrompt />
          <OfflineWarmup />
          <ActivityPing />
          <AnnouncementGate />
          <PullToRefresh />
          <UpdateBanner />
          <SearchDialog role={profile.role} userId={profile.id} aftersales={!!aftersales} attendance={!!attendance} crm={!!crm} crmManager={crm === "manager"} tenderCreate={tenderCreate} />
        </div>
      </NotificationsProvider>
      </UnreadProvider>
      </MarkupProvider>
    </OutboxProvider>
  );
}
