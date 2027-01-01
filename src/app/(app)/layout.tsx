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
import { requireActiveProfile } from "@/lib/auth/session";
import { resolveAvatarUrls } from "@/lib/storage";
import { createClient } from "@/lib/supabase/server";

/** Shell for every signed-in, approved screen. Pending/deactivated users are sent to /pending. */
export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const profile = await requireActiveProfile();
  const supabase = await createClient();
  const [[avatarUrl], banner, aftersales, attendance, badges] = await Promise.all([
    resolveAvatarUrls(supabase, [profile.avatar_url]),
    loadMyBanner(supabase),
    getModuleLevel(profile, "aftersales"),
    getModuleLevel(profile, "attendance"),
    // Every badge (sidebar, phone tabs and More) from one loader — the sidebar refreshes the same counts later.
    loadBadgeCounts(supabase, profile, "layout"),
  ]);
  const { unread, notifications: notifCount, newRequests, ticketCount, punchedIn, inboxActions, workOverdue } = badges;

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
          <Sidebar profile={profile} avatarUrl={avatarUrl} newRequests={newRequests} aftersales={!!aftersales} attendance={!!attendance} ticketCount={ticketCount} punchedIn={punchedIn} inboxActions={inboxActions} workOverdue={workOverdue} initialCollapsed={(await cookies()).get(SIDEBAR_COOKIE)?.value === "collapsed"} />
          <div className="flex min-w-0 flex-1 flex-col">
            <MobileHeader profile={profile} avatarUrl={avatarUrl} />
            <TopBanner initial={banner} />
            <OfflineBanner />
            <AppMain>
              <OutboxPanel compact />
              {children}
            </AppMain>
          </div>
          <BottomTabs role={profile.role} newRequests={newRequests ?? 0} aftersales={!!aftersales} attendance={!!attendance} punchedIn={punchedIn ?? false} ticketCount={ticketCount ?? 0} inboxActions={inboxActions ?? 0} workOverdue={workOverdue ?? 0} />
          <InstallPrompt />
          <OfflineWarmup />
          <ActivityPing />
          <AnnouncementGate />
          <PullToRefresh />
          <UpdateBanner />
          <SearchDialog role={profile.role} userId={profile.id} aftersales={!!aftersales} attendance={!!attendance} />
        </div>
      </NotificationsProvider>
      </UnreadProvider>
      </MarkupProvider>
    </OutboxProvider>
  );
}
