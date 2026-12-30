"use client";

import { UnreadProvider } from "@/components/chat/unread-provider";
import { AppMain } from "@/components/layout/app-main";
import { Sidebar } from "@/components/layout/sidebar";
import { NotificationsProvider } from "@/components/notifications/notifications-provider";
import type { PageWidth } from "@/lib/page-width";
import type { Profile } from "@/types/database";

const ME = {
  id: "me", first_name: "Sarah", last_name: "Pullicino", email: "sarah@example.com", phone: null, avatar_url: null,
  role: "admin", status: "active", approved_by: null, approved_at: null, created_at: "2026-01-01", updated_at: "2026-01-01",
} as Profile;

/** Development previews: ?shell=1 shows the page inside the real sidebar and page width, as in the app. */
export function DevMain({ shell, width = "wide", className, children }: { shell?: boolean; width?: PageWidth; className?: string; children: React.ReactNode }) {
  if (!shell) return <main className={className}>{children}</main>;
  return (
    <UnreadProvider initial={3}>
      <NotificationsProvider userId="me" initial={2}>
        <div className="flex min-h-dvh">
          <Sidebar profile={ME} avatarUrl={null} aftersales attendance />
          <div className="flex min-w-0 flex-1 flex-col">
            <AppMain width={width}>{children}</AppMain>
          </div>
        </div>
      </NotificationsProvider>
    </UnreadProvider>
  );
}
