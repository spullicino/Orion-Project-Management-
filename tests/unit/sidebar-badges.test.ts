import { readFileSync } from "node:fs";
import { createElement, type ComponentType, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { UnreadProvider } from "@/components/chat/unread-provider";
import { badgeTitle, Sidebar } from "@/components/layout/sidebar";
import { NotificationsProvider } from "@/components/notifications/notifications-provider";
import type { Profile } from "@/types/database";

// Prompt 5C: the computer sidebar rendered the way the app layout renders it — inside the real
// unread-messages and notifications providers, fed from the real badge loader. Only the
// network edges (Supabase, server actions, the router) are stand-ins.
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ usePathname: () => "/home", useRouter: () => ({ push: () => {}, refresh: () => {} }) }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ channel: () => ({ on() { return this; }, subscribe() { return this; } }), removeChannel: () => {} }) }));
vi.mock("@/app/(app)/notifications/actions", () => ({ loadNotificationCount: async () => ({ ok: true, data: 5 }) }));
vi.mock("@/app/(app)/chats/actions", () => ({ loadUnreadTotal: async () => ({ ok: true, data: 4 }) }));
vi.mock("@/app/(app)/badge-actions", () => ({ refreshBadges: async () => ({ ok: false, error: "test" }) }));
vi.mock("@/components/pwa/refresh", () => ({ RefreshButton: () => null }));
const level: Record<string, string | null> = { aftersales: "agent", attendance: "agent" };
vi.mock("@/lib/modules", () => ({ getModuleLevel: async (_p: unknown, m: string) => level[m] ?? null }));

/** A Supabase stand-in: every count query answers with the number for its table. */
function fakeDb(counts: Record<string, number>, opts: { unread?: number; punch?: "in" | "out" | null; fail?: string[] } = {}) {
  const seen: string[] = [];
  const query = (table: string) => {
    const q = {
      select: () => q, is: () => q, eq: () => q, in: () => q, or: () => q, order: () => q, limit: () => q,
      maybeSingle: async () => ({ data: opts.punch ? { kind: opts.punch, at: "2026-12-30T08:00:00Z" } : null, error: null }),
      then: (ok: (r: unknown) => unknown) => {
        seen.push(table);
        const error = opts.fail?.includes(table) ? { message: "denied" } : null;
        return Promise.resolve(ok({ count: error ? null : (counts[table] ?? 0), data: null, error }));
      },
    };
    return q;
  };
  return { seen, db: { from: query, rpc: async () => ({ data: opts.unread ?? 0, error: null }) } };
}

const profile = { id: "me", first_name: "Shawn", last_name: "Test", email: "x@example.com", role: "admin", status: "active" } as unknown as Profile;

// The real providers (children passed the createElement way).
const Unread = UnreadProvider as ComponentType<{ initial: number; children?: ReactNode }>;
const Notifications = NotificationsProvider as ComponentType<{ userId: string; initial: number; children?: ReactNode }>;

async function layoutSidebar(collapsed: boolean, db: ReturnType<typeof fakeDb>["db"], who: Profile = profile) {
  const { loadBadgeCounts } = await import("@/lib/data/badges");
  const c = await loadBadgeCounts(db as never, who);
  // Same nesting and props as src/app/(app)/layout.tsx.
  return renderToStaticMarkup(
    createElement(
      Unread,
      { initial: c.unread },
      createElement(
        Notifications,
        { userId: who.id, initial: c.notifications },
        createElement(Sidebar, { profile: who, avatarUrl: null, newRequests: c.newRequests, aftersales: true, attendance: true, ticketCount: c.ticketCount, punchedIn: c.punchedIn, initialCollapsed: collapsed }),
      ),
    ),
  );
}

describe("computer sidebar badges, real providers and loader (5C)", () => {
  const counts = { notifications: 5, material_requests: 2, as_tickets: 3 };
  it("expanded: every count reaches its row", async () => {
    const { db } = fakeDb(counts, { unread: 4, punch: "in" });
    const h = await layoutSidebar(false, db);
    expect(h).toContain('aria-label="5 unread notifications"');
    expect(h).toContain('aria-label="4 unread messages"');
    expect(h).toContain('aria-label="3 tickets for you"');
    expect(h).toContain('aria-label="2 new material requests"');
    expect(h).toContain('aria-label="punched in"');
    expect(h).toContain('title="Notifications: 5 unread notifications"');
  });
  it("collapsed: a number bubble on each icon and the punched-in dot", async () => {
    const { db } = fakeDb(counts, { unread: 4, punch: "in" });
    const h = await layoutSidebar(true, db);
    for (const [href, n] of [["/notifications", "5"], ["/chats", "4"], ["/aftersales", "3"], ["/overview", "2"]]) expect(h).toMatch(new RegExp(`data-badge="${href}"[^>]*>${n}<`));
    expect(h).toContain('aria-label="punched in"');
  });
  it("a failing source shows no badge, is logged, and doesn't take the others down", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const { db } = fakeDb(counts, { unread: 4, fail: ["notifications"] });
    const h = await layoutSidebar(false, db);
    expect(h).not.toMatch(/aria-label="\d+ unread notifications"/);
    expect(h).toContain('title="Notifications: no unread notifications"');
    expect(h).toContain('aria-label="3 tickets for you"');
    expect(err).toHaveBeenCalledWith(expect.stringContaining("[badges] notifications count failed"));
    err.mockRestore();
  });
  it("only asks for what the person can see (no material requests below manager; no tickets without Aftersales)", async () => {
    level.aftersales = null;
    const { db, seen } = fakeDb(counts);
    const { loadBadgeCounts } = await import("@/lib/data/badges");
    const c = await loadBadgeCounts(db as never, { ...profile, role: "technician" } as Profile);
    expect(seen).not.toContain("material_requests");
    expect(seen).not.toContain("as_tickets");
    expect(c.newRequests).toBe(0);
    expect(c.ticketCount).toBe(0);
    level.aftersales = "agent";
  });
  it("hover text always says the count, including none", () => {
    const b = { newRequests: 0, ticketCount: 0, punchedIn: false };
    expect(badgeTitle({ href: "/notifications", label: "Notifications" }, b, 0, 0)).toBe("Notifications: no unread notifications");
    expect(badgeTitle({ href: "/attendance", label: "Time & Attendance" }, b, 0, 0)).toBe("Time & Attendance: not punched in");
    expect(badgeTitle({ href: "/projects", label: "Projects" }, b, 0, 0)).toBeUndefined();
  });
  it("the layout and the sidebar refresh use the same loader", () => {
    expect(readFileSync("src/app/(app)/layout.tsx", "utf8")).toContain("loadBadgeCounts(supabase, profile)");
    expect(readFileSync("src/app/(app)/badge-actions.ts", "utf8")).toContain("loadBadgeCounts(await createClient(), me)");
    expect(readFileSync("src/components/layout/sidebar.tsx", "utf8")).toContain("refreshBadges()");
  });
});
