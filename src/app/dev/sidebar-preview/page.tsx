import { notFound } from "next/navigation";
import { UnreadProvider } from "@/components/chat/unread-provider";
import { Sidebar } from "@/components/layout/sidebar";
import { PhoneMenu } from "@/components/profile/phone-menu";
import { NotificationsProvider } from "@/components/notifications/notifications-provider";
import type { Profile } from "@/types/database";

/** Development-only: the desktop menu (and, on a phone, the Profile menu) — ?role=technician|manager|admin, ?aftersales=0. */
export default async function SidebarPreview({ searchParams }: { searchParams: Promise<{ role?: string; aftersales?: string }> }) {
  const sp = await searchParams;
  const role = (["basic", "technician", "manager", "admin"].includes(sp.role ?? "") ? sp.role : "admin") as Profile["role"];
  const aftersales = sp.aftersales !== "0";
  if (process.env.NODE_ENV !== "development") notFound();
  const now = new Date().toISOString();
  const profile = {
    id: "me", first_name: "Sarah", last_name: "Pullicino", email: "sarah@example.com", phone: null, avatar_url: null,
    role, status: "active", approved_by: null, approved_at: null, created_at: now, updated_at: now,
  } as Profile;
  return (
    <UnreadProvider initial={0}>
      <NotificationsProvider userId="me" initial={2}>
        <div className="flex min-h-dvh">
          <Sidebar profile={profile} avatarUrl={null} newRequests={1} aftersales={aftersales} attendance ticketCount={1} />
          <main className="flex-1 p-4 md:p-8">
            <PhoneMenu role={role} aftersales={aftersales} />
          </main>
        </div>
      </NotificationsProvider>
    </UnreadProvider>
  );
}
