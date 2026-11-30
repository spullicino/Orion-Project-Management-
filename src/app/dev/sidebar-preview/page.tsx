import { notFound } from "next/navigation";
import { UnreadProvider } from "@/components/chat/unread-provider";
import { Sidebar } from "@/components/layout/sidebar";
import { NotificationsProvider } from "@/components/notifications/notifications-provider";
import type { Profile } from "@/types/database";

/** Development-only: the desktop menu for an administrator with every module (to check it scrolls in short windows). */
export default async function SidebarPreview() {
  if (process.env.NODE_ENV !== "development") notFound();
  const now = new Date().toISOString();
  const profile = {
    id: "me", first_name: "Sarah", last_name: "Pullicino", email: "sarah@example.com", phone: null, avatar_url: null,
    role: "admin", status: "active", approved_by: null, approved_at: null, created_at: now, updated_at: now,
  } as Profile;
  return (
    <UnreadProvider initial={0}>
      <NotificationsProvider userId="me" initial={2}>
        <div className="flex min-h-dvh">
          <Sidebar profile={profile} avatarUrl={null} newRequests={1} aftersales attendance ticketCount={1} />
          <main className="flex-1 p-8">Page</main>
        </div>
      </NotificationsProvider>
    </UnreadProvider>
  );
}
