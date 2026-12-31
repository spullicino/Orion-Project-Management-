import { readFileSync } from "node:fs";
import { createElement, type ComponentType, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { AttendanceTabs, attendanceTabs } from "@/components/attendance/attendance-tabs";
import { UnreadProvider } from "@/components/chat/unread-provider";
import { MobileHeader } from "@/components/layout/mobile-header";
import { moreNav, phoneTabs } from "@/components/layout/nav-items";
import { Sidebar } from "@/components/layout/sidebar";
import { NotificationsProvider } from "@/components/notifications/notifications-provider";
import { AvatarUpload } from "@/components/profile/avatar-upload";
import { UserAvatar } from "@/components/ui/avatar";
import type { Profile } from "@/types/database";

// Prompt 5G final-gate blockers: Notifications badge on every surface, Time & Attendance
// tabs on wide screens, and the Profile photo.
let path = "/home";
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ usePathname: () => path, useRouter: () => ({ push: () => {}, refresh: () => {} }) }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ channel: () => ({ on() { return this; }, subscribe() { return this; } }), removeChannel: () => {} }) }));
vi.mock("@/app/(app)/notifications/actions", () => ({ loadNotificationCount: async () => ({ ok: false, error: "test" }) }));
vi.mock("@/app/(app)/chats/actions", () => ({ loadUnreadTotal: async () => ({ ok: false, error: "test" }) }));
vi.mock("@/app/(app)/badge-actions", () => ({ refreshBadges: async () => ({ ok: false, error: "test" }) }));
vi.mock("@/app/(app)/profile/actions", () => ({ createAvatarUpload: async () => ({ error: "test" }), saveAvatar: async () => ({}) }));
vi.mock("@/components/pwa/refresh", () => ({ RefreshButton: () => null }));
vi.mock("browser-image-compression", () => ({ default: async (f: unknown) => f }));

const me = { id: "me", first_name: "Shawn", last_name: "Pullicino", email: "x@example.com", role: "admin", status: "active", avatar_url: "me/photo.jpg" } as unknown as Profile;
const Unread = UnreadProvider as ComponentType<{ userId?: string; initial: number | null; children?: ReactNode }>;
const Notes = NotificationsProvider as ComponentType<{ userId: string; initial: number | null; children?: ReactNode }>;
/** The app layout's nesting: providers around the computer sidebar and the phone header. */
const shell = (notifications: number | null, collapsed = false) =>
  renderToStaticMarkup(
    createElement(Unread, { userId: "me", initial: 0 }, createElement(Notes, { userId: "me", initial: notifications }, createElement(Sidebar, { profile: me, avatarUrl: null, aftersales: true, attendance: true, initialCollapsed: collapsed }), createElement(MobileHeader, { profile: me, avatarUrl: null }))),
  );
const notifLinks = (h: string) => [...h.matchAll(/<a[^>]*href="\/notifications"[^>]*>[\s\S]*?<\/a>/g)].map((m) => m[0]);

describe("Notifications badge on every surface (5G)", () => {
  it("unread > 0: the exact number on the computer menu (expanded and collapsed) and the phone bell", () => {
    for (const collapsed of [false, true]) {
      const [side, bell] = notifLinks(shell(3, collapsed));
      expect(side).toContain('aria-label="3 unread notifications"');
      expect(side).toContain('data-count="3"');
      expect(side).toContain('data-badge-source="layout"');
      expect(bell).toContain('aria-label="Notifications, 3 unread"');
      expect(bell).toMatch(/>3<\/span>/);
      expect(bell).toContain('data-badge-source="layout"');
    }
  });
  it("over 99: 99+ everywhere, the full number in the labels", () => {
    const [side, bell] = notifLinks(shell(120));
    expect(side).toContain('aria-label="120 unread notifications"');
    expect(side).toContain(">99+<");
    expect(bell).toContain('aria-label="Notifications, 120 unread"');
    expect(bell).toContain(">99+<");
  });
  it("proven 0: no badge anywhere; unknown (server couldn't prove it): none yet, marked unknown", () => {
    for (const [n, source] of [[0, "layout"], [null, "unknown"]] as const) {
      const [side, bell] = notifLinks(shell(n));
      expect(side).not.toContain("unread notifications");
      expect(bell).toContain('aria-label="Notifications"');
      expect(bell).not.toMatch(/bg-destructive/);
      expect(bell).toContain(`data-badge-source="${source}"`);
    }
  });
  it("phones: the bell is Notifications' home (not a More row or a tab), and More's dot is unchanged", () => {
    expect(moreNav({ role: "admin", aftersales: true, attendance: true }).some((i) => i.href === "/notifications")).toBe(false);
    expect(phoneTabs({ role: "admin", aftersales: true, attendance: true }).some((t) => t.href === "/notifications")).toBe(false);
  });
  it("refresh, navigation, reload and failed refreshes keep the last proven count (5E lifecycle) — wired here too", () => {
    const src = (f: string) => readFileSync(f, "utf8");
    expect(src("src/components/notifications/notifications-provider.tsx")).toMatch(/typeof res\.data === "number"[\s\S]*setSource\("refresh"\)/);
    expect(src("src/components/notifications/notifications-provider.tsx")).toContain('setSource("memory")');
    expect(src("tests/unit/sidebar-badges.test.ts")).toContain("lifecycle: open with counts");
  });
});

describe("Time & Attendance tabs (5G)", () => {
  it("the shared section tabs: wrap on computers (no clipped Settings), scroll with › on phones", () => {
    path = "/attendance/settings";
    const h = renderToStaticMarkup(createElement(AttendanceTabs, { manager: true, hr: true }));
    path = "/home";
    expect(h).toContain('aria-label="Time &amp; Attendance"');
    expect(h).toContain("md:overflow-visible"); // computers: no scroll box to clip into
    expect(h).toContain("md:flex-wrap"); // …and a second row when the tabs don't fit
    expect(h).toContain("overflow-x-auto"); // phones still scroll sideways
    expect(h).toMatch(/<a[^>]*href="\/attendance\/settings"[^>]*aria-current="page"|<a[^>]*aria-current="page"[^>]*href="\/attendance\/settings"/);
    expect([...h.matchAll(/<li/g)]).toHaveLength(11);
  });
  it("same tabs as before for each person", () => {
    expect(attendanceTabs({ manager: true, hr: true }).map((t) => t.label)).toEqual(["Punch", "Leave", "Leave calendar", "Attendance overview", "Who's in", "Daily hours", "Timesheets", "Reports", "Employees", "Work locations", "Settings"]);
    expect(attendanceTabs({ manager: false, hr: false }).some((t) => t.label === "Settings" || t.label === "Work locations")).toBe(false);
    expect(attendanceTabs({ employee: true }).map((t) => t.label)).toEqual(["Punch", "Leave", "Leave calendar"]);
    const leave = attendanceTabs({ manager: true, hr: true });
    expect(leave.filter((t) => t.match("/attendance/leave/calendar")).map((t) => t.label)).toEqual(["Leave calendar"]);
  });
});

describe("Profile photo (5G)", () => {
  const url = "https://x.supabase.co/storage/v1/object/sign/avatars/me/photo.jpg?token=fresh";
  it("photo present: Profile shows the same photo link as the header, loaded straight away", () => {
    const profile = renderToStaticMarkup(createElement(AvatarUpload, { profile: me, avatarUrl: url }));
    const header = renderToStaticMarkup(createElement(MobileHeader, { profile: me, avatarUrl: url }));
    const src = (h: string) => h.match(/<img[^>]*src="([^"]+)"[^>]*data-avatar="photo"/)?.[1];
    expect(src(profile)).toBe(url);
    expect(src(header)).toBe(url);
    expect(profile).toContain('loading="eager"');
    expect(profile).toContain("Change photo");
    expect(profile).toContain("Remove");
  });
  it("no photo: initials, and Add photo (no Remove)", () => {
    const h = renderToStaticMarkup(createElement(AvatarUpload, { profile: { ...me, avatar_url: null }, avatarUrl: null }));
    expect(h).toContain('data-avatar="initials"');
    expect(h).toContain(">SP<");
    expect(h).toContain("Add photo");
    expect(h).not.toContain("Remove");
  });
  it("photo saved but its link couldn't be made: initials (not a blank circle), still Change / Remove", () => {
    const h = renderToStaticMarkup(createElement(AvatarUpload, { profile: me, avatarUrl: null }));
    expect(h).toContain(">SP<");
    expect(h).toContain("Change photo");
    expect(h).toContain("Remove");
  });
  it("broken link: the photo falls back to initials when it fails to load", () => {
    const h = renderToStaticMarkup(createElement(UserAvatar, { person: me, src: url, size: 80 }));
    expect(h).toContain('data-avatar="photo"');
    // onError → initials (the img's error handler; checked in a browser for the checkpoint)
    expect(readFileSync("src/components/ui/avatar.tsx", "utf8")).toMatch(/onError=\{\(\) => setFailed\(src\)\}[\s\S]*data-avatar="initials"/);
  });
});

describe("Smaller fixes (5G)", () => {
  it("search says Nothing found only once that exact search has answered; sheets clear the home bar", () => {
    // Prompt 7: an empty state that says why (still typing / searching / nothing matches).
    expect(readFileSync("src/components/layout/search.tsx", "utf8")).toContain("noMatchState({ tooShort, busy, answered: doneFor === text })");
    expect(readFileSync("src/components/layout/bottom-tabs.tsx", "utf8").match(/pb-\[calc\(1rem\+env\(safe-area-inset-bottom\)\)\]/g)).toHaveLength(2);
  });
});
