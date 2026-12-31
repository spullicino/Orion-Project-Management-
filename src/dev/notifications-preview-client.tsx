"use client";

// Development-only: notification screens with sample data.
import { NotificationSettings } from "@/components/notifications/notification-settings";
import { NotificationsList } from "@/components/notifications/notifications-list";
import { NotificationsProvider } from "@/components/notifications/notifications-provider";

const ago = (m: number) => new Date(Date.now() - m * 60_000).toISOString();

const PREVIEW_NOW = Date.now();

export function NotificationsPreviewClient() {
  return (
    <NotificationsProvider userId="preview" initial={3}>
      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        <NotificationsList
          nowMs={PREVIEW_NOW}
          initial={[
            { id: "n1", type: "mention", title: "Mark Borg mentioned you in Valletta Office Fit-out", body: "@Tina can you check the east wall?", link: "/chats/x", read_at: null, created_at: ago(3), files: 2, project: { name: "Valletta Office Fit-out", color: "#2d57a3" } },
            { id: "n2", type: "task.assigned", title: "Mark Borg assigned you a task", body: "Data cabling", link: "/projects/p/board?task=t", read_at: null, created_at: ago(40), project: { name: "OG5376 - Solair Apartments", color: "#16a34a" } },
            { id: "n6", type: "task.comment", title: "Joe Vella commented on “Electrical first fix”", body: "The client asked us to move the two sockets in the meeting room 30 cm to the left to line up with the new desks, and to add a data point next to each.", link: "/projects/p/board?task=t4", read_at: null, created_at: ago(20) },
            { id: "n3", type: "task.overdue", title: "Overdue: Electrical first fix", body: null, link: "/projects/p/board?task=t4", read_at: null, created_at: ago(60 * 7), project: { name: "Valletta Office Fit-out", color: "#2d57a3" } },
            { id: "n4", type: "daily.new", title: "Tom Debono posted a daily update · Mosta Solar Installation", body: "Mounting rails installed on south roof.", link: "/projects/p/diary", read_at: ago(60), created_at: ago(60 * 26), files: 4, docs: 1, project: { name: "Mosta Solar Installation", color: "#f59e0b" } },
            { id: "n5", type: "ticket.customer", title: "OGT-1042: the customer wrote", body: "Please see the attached photos of the panel.", link: "/aftersales/tickets/1042", read_at: ago(30), created_at: ago(60 * 30), files: 1 },
          ]}
        />
        <NotificationSettings initial={{ push_enabled: true, email_digest: false, types: { "daily.new": false }, quiet_hours_from: "21:00", quiet_hours_to: "07:00" }} pushAvailable />
      </div>
    </NotificationsProvider>
  );
}
