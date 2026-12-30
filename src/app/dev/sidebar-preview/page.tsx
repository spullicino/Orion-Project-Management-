import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { SIDEBAR_COOKIE } from "@/components/layout/nav-items";
import { UnreadProvider } from "@/components/chat/unread-provider";
import { Sidebar } from "@/components/layout/sidebar";
import { BottomTabs } from "@/components/layout/bottom-tabs";
import { SearchDialog } from "@/components/layout/search";
import { NotificationsProvider } from "@/components/notifications/notifications-provider";
import type { Profile } from "@/types/database";

/** Development-only: the desktop menu, and on a phone the bottom bar with Create and More — ?role=basic|technician|manager|admin, ?aftersales=0, ?attendance=0, ?collapsed=1, ?badge=0|9|120 (every badge). */
export default async function SidebarPreview({ searchParams }: { searchParams: Promise<{ role?: string; aftersales?: string; attendance?: string; collapsed?: string; badge?: string }> }) {
  const sp = await searchParams;
  const role = (["basic", "technician", "manager", "admin"].includes(sp.role ?? "") ? sp.role : "admin") as Profile["role"];
  const aftersales = sp.aftersales !== "0";
  const attendance = sp.attendance !== "0";
  const badge = sp.badge === undefined ? null : Number(sp.badge);
  if (process.env.NODE_ENV !== "development") notFound();
  const now = new Date().toISOString();
  const profile = {
    id: "me", first_name: "Sarah", last_name: "Pullicino", email: "sarah@example.com", phone: null, avatar_url: null,
    role, status: "active", approved_by: null, approved_at: null, created_at: now, updated_at: now,
  } as Profile;
  return (
    <UnreadProvider initial={badge ?? 4}>
      <NotificationsProvider userId="me" initial={badge ?? 2}>
        <div className="flex min-h-dvh">
          <Sidebar profile={profile} avatarUrl={null} newRequests={badge ?? 1} aftersales={aftersales} attendance={attendance} ticketCount={badge ?? 1} punchedIn={badge !== 0} initialCollapsed={sp.collapsed ? sp.collapsed === "1" : (await cookies()).get(SIDEBAR_COOKIE)?.value === "collapsed"} />
          <main className="flex-1 p-4 pb-[calc(6rem+env(safe-area-inset-bottom))] md:p-8">
            {Array.from({ length: 30 }, (_, i) => (
              <p key={i} className="border-b py-3">Page content line {i + 1}</p>
            ))}
          </main>
          <BottomTabs role={role} newRequests={2} aftersales={aftersales} attendance={attendance} punchedIn ticketCount={3} />
          <SearchDialog role={role} userId="me" aftersales={aftersales} attendance={attendance} />
        </div>
      </NotificationsProvider>
    </UnreadProvider>
  );
}
