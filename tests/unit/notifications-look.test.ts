import { createElement, type ComponentType, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Notification } from "@/app/(app)/notifications/actions";
import { NotificationsList } from "@/components/notifications/notifications-list";
import { NotificationsProvider } from "@/components/notifications/notifications-provider";
import { isUnread, notificationLook, showMarkAllRead } from "@/lib/notification-read";

// Prompt 5F: the Notifications page, the menu badge and "Mark all as read" agree on one
// definition of unread (read_at empty), and read rows no longer look bold.
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {}, refresh: () => {} }) }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ channel: () => ({ on() { return this; }, subscribe() { return this; } }), removeChannel: () => {} }) }));
vi.mock("@/app/(app)/notifications/actions", () => ({ loadNotifications: async () => ({ ok: true, data: [] }), markNotificationsRead: async () => ({ ok: true }), loadNotificationCount: async () => ({ ok: true, data: 0 }), reportUnreadMismatch: async () => ({ ok: true }) }));

const READ = "2026-12-30T12:01:12.255Z";
const note = (i: number, read: boolean, type = "task.assigned"): Notification => ({ id: `n${i}`, type, title: `Note ${i}`, body: null, link: null, read_at: read ? READ : null, created_at: `2026-12-30T10:${String(i).padStart(2, "0")}:00Z` });
const Provider = NotificationsProvider as ComponentType<{ userId: string; initial: number | null; children?: ReactNode }>;
const page = (items: Notification[], badge: number) => renderToStaticMarkup(createElement(Provider, { userId: "me", initial: badge }, createElement(NotificationsList, { initial: items, nowMs: Date.parse("2026-12-30T12:00:00Z") })));
const rows = (h: string) => [...h.matchAll(/<li class="([^"]*)" data-unread="(true|false)">([\s\S]*?)<\/li>/g)].map((m) => ({ cls: m[1], unread: m[2] === "true", inner: m[3] }));

/** The menu badge's count over the same rows (read_at empty; see unreadNotificationCount). */
async function badgeOver(items: Notification[]) {
  const { unreadNotificationCount } = await import("@/lib/data/badges");
  const unread = items.filter((n) => n.read_at === null);
  const q = { select: () => q, is: () => q, order: () => q, limit: () => q, then: (ok: (r: unknown) => unknown) => Promise.resolve(ok({ data: unread.map((n) => ({ id: n.id })), count: unread.length, error: null, status: 200 })) };
  return (await unreadNotificationCount({ from: () => q } as never)).count;
}

describe("Notifications page: read vs unread (5F)", () => {
  it("read rows look read: normal weight, grey, no tint, bar, dot or ✓", () => {
    const look = notificationLook({ read_at: READ, type: "task.assigned" });
    expect(look).toEqual({ unread: false, row: "", title: "font-normal text-muted-foreground", icon: "bg-muted text-muted-foreground" });
    const [r] = rows(page([note(1, true)], 0));
    expect(r.unread).toBe(false);
    expect(r.cls).not.toContain("bg-primary/5");
    expect(r.inner).toContain("font-normal text-muted-foreground");
    expect(r.inner).not.toMatch(/font-semibold|Unread|Mark as read/);
  });
  it("unread rows look unread: semibold, tint, left bar, and a dot or ✓", () => {
    expect(notificationLook({ read_at: null, type: "task.assigned" })).toMatchObject({ unread: true, title: "font-semibold text-foreground" });
    expect(notificationLook({ read_at: null, type: "task.overdue" }).icon).toContain("text-destructive");
    expect(notificationLook({ read_at: READ, type: "task.overdue" }).icon).toBe("bg-muted text-muted-foreground");
    const [r] = rows(page([note(1, false)], 1));
    expect(r.unread).toBe(true);
    expect(r.cls).toContain("bg-primary/5");
    expect(r.cls).toContain("inset_3px");
    expect(r.inner).toContain("font-semibold text-foreground");
    expect(r.inner).toContain('<span class="sr-only">Unread: </span>');
    // Until the row is measured it shows the dot; once the whole message fits, the ✓ instead.
    expect(r.inner).toMatch(/aria-label="Unread — open it to read the rest"|aria-label="Mark as read: Note 1"/);
  });
  it("Shawn's case — 40 read: nothing bold, no Mark all as read, badge 0", async () => {
    const all = Array.from({ length: 40 }, (_, i) => note(i, true));
    const h = page(all, 0);
    expect(rows(h)).toHaveLength(40);
    expect(rows(h).every((r) => !r.unread && !r.inner.includes("font-semibold"))).toBe(true);
    expect(h).not.toContain("Mark all as read");
    expect(await badgeOver(all)).toBe(0);
  });
  it("mixed: only the unread ones stand out, and the badge equals them", async () => {
    const mixed = [note(1, false), note(2, true), note(3, false), note(4, true), note(5, true)];
    const h = page(mixed, 2);
    expect(rows(h).map((r) => r.unread)).toEqual([true, false, true, false, false]);
    expect(rows(h).filter((r) => r.inner.includes("font-semibold"))).toHaveLength(2);
    expect(h).toContain("Mark all as read");
    expect(await badgeOver(mixed)).toBe(mixed.filter(isUnread).length);
  });
  it("all unread: every row stands out; badge = rows", async () => {
    const all = Array.from({ length: 6 }, (_, i) => note(i, false));
    const h = page(all, 6);
    expect(rows(h).every((r) => r.unread && r.inner.includes("font-semibold"))).toBe(true);
    expect(h).toContain("Mark all as read");
    expect(await badgeOver(all)).toBe(6);
  });
  it("Mark all as read: shown when anything is unread — on screen or older ones the badge counts", () => {
    expect(showMarkAllRead([note(1, true)], 0)).toBe(false);
    expect(showMarkAllRead([note(1, false)], 0)).toBe(true);
    expect(showMarkAllRead([note(1, true)], 3)).toBe(true); // unread further down ("Show older")
    expect(showMarkAllRead([], 0)).toBe(false);
    expect(page([note(1, true)], 3)).toContain("Mark all as read");
  });
});
