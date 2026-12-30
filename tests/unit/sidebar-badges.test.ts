import { readFileSync } from "node:fs";
import { createElement, type ComponentType, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { UnreadProvider } from "@/components/chat/unread-provider";
import { Sidebar } from "@/components/layout/sidebar";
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

type Row = { id: string; user_id: string; read_at: string | null; created_at: string } & Record<string, unknown>;

/**
 * A Supabase stand-in with real filtering: `.is()`, `.eq()`, `.limit()`, and "read own" for
 * notifications (only the signed-in person's rows). `header: false` drops the count header, as
 * the live failure did: a count-only (HEAD) request then gets no total and no error.
 */
function fakeDb(counts: Record<string, number>, opts: { unread?: number; punch?: "in" | "out" | null; fail?: string[]; notifications?: Row[]; me?: string; header?: boolean } = {}) {
  const seen: string[] = [];
  const query = (table: string) => {
    let head = false;
    let wantCount = false;
    let limit = Infinity;
    const filters: ((r: Row) => boolean)[] = [];
    const q = {
      select: (_cols?: string, o?: { count?: string; head?: boolean }) => ((head = !!o?.head), (wantCount = !!o?.count), q),
      is: (c: string, v: null) => (filters.push((r) => r[c] === v), q),
      eq: (c: string, v: unknown) => (filters.push((r) => r[c] === v), q),
      in: () => q, or: () => q, order: (...args: unknown[]) => (void args, q), lt: () => q,
      limit: (n: number) => ((limit = n), q),
      maybeSingle: async () => ({ data: opts.punch ? { kind: opts.punch, at: "2026-12-30T08:00:00Z" } : null, error: null }),
      then: (ok: (r: unknown) => unknown) => {
        seen.push(head ? `HEAD ${table}` : table);
        const error = opts.fail?.includes(table) ? { message: "denied" } : null;
        if (error) return Promise.resolve(ok({ count: null, data: null, error }));
        if (table === "notifications" && opts.notifications) {
          const all = opts.notifications.filter((r) => r.user_id === (opts.me ?? "me") && filters.every((f) => f(r)));
          const rows = all.slice(0, limit);
          return Promise.resolve(ok({ count: wantCount && opts.header !== false ? all.length : null, data: head ? null : rows, error: null }));
        }
        return Promise.resolve(ok({ count: opts.header === false ? null : (counts[table] ?? 0), data: head ? null : [], error: null }));
      },
    };
    return q;
  };
  return { seen, db: { from: query, rpc: async () => ({ data: opts.unread ?? 0, error: null }) } };
}

const note = (id: string, read_at: string | null, user_id = "me"): Row => ({ id, user_id, read_at, created_at: `2026-12-30T0${id.length}:00:00Z`, type: "task.assigned", title: id, body: null, link: null });

const profile = { id: "me", first_name: "Shawn", last_name: "Test", email: "x@example.com", role: "admin", status: "active" } as unknown as Profile;

// The real providers (children passed the createElement way).
const Unread = UnreadProvider as ComponentType<{ initial: number; children?: ReactNode }>;
const Notifications = NotificationsProvider as ComponentType<{ userId: string; initial: number; children?: ReactNode }>;

/** The opening <a …> tag of a menu link. */
const link = (html: string, href: string) => html.match(new RegExp(`<a[^>]*href="${href}"[^>]*>`))?.[0] ?? "";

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
    expect(link(h, "/notifications")).toContain('data-count="0"');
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
  it("collapsed: the icon's hover name carries the count; expanded rows rely on the visible badge", async () => {
    const { db } = fakeDb(counts, { unread: 4 });
    const open = await layoutSidebar(false, db);
    const shut = await layoutSidebar(true, db);
    expect(shut).toContain('title="Notifications (5)"');
    expect(shut).toContain('title="Chats (4)"');
    expect(link(open, "/notifications")).not.toContain("title=");
    expect(link(open, "/notifications")).toContain('data-count="5"');
  });
  it("the layout and the sidebar refresh use the same loader", () => {
    expect(readFileSync("src/app/(app)/layout.tsx", "utf8")).toContain("loadBadgeCounts(supabase, profile)");
    expect(readFileSync("src/app/(app)/badge-actions.ts", "utf8")).toContain("loadBadgeCounts(await createClient(), me)");
    expect(readFileSync("src/components/layout/sidebar.tsx", "utf8")).toContain("refreshBadges()");
  });
});

describe("Notifications badge agrees with the Notifications page (5D)", () => {
  const today = "2026-12-30T09:00:00Z";
  const rows = [
    note("a", null), note("bb", null), note("ccc", null), // unread (bold on the page)
    note("dddd", today), // read
    note("eeeee", null, "someone-else"), // somebody else's: never counted, never listed
  ];
  /** What the page shows as unread: its own list query, rows with no read_at. */
  async function pageUnread(db: ReturnType<typeof fakeDb>["db"]) {
    const res = await (db.from("notifications").select("*, project:projects(name, color)").order("created_at", { ascending: false }).limit(40) as unknown as Promise<{ data: Row[] }>);
    return res.data.filter((n) => !n.read_at).length;
  }

  it("badge = the page's unread rows: unread counted, read and other people's left out", async () => {
    const { db } = fakeDb({}, { notifications: rows });
    const { unreadNotificationCount } = await import("@/lib/data/badges");
    expect(await pageUnread(db)).toBe(3);
    expect((await unreadNotificationCount(db as never)).count).toBe(3);
  });
  it("the live failure: no count header (no error) — the page lists 3 unread, the badge still shows 3", async () => {
    const { db, seen } = fakeDb({}, { notifications: rows, header: false });
    const { unreadNotificationCount } = await import("@/lib/data/badges");
    expect(await pageUnread(db)).toBe(3);
    expect((await unreadNotificationCount(db as never)).count).toBe(3);
    // The old count-only request: no total, no error — the badge said "no unread notifications".
    const old = await (db.from("notifications").select("id", { count: "exact", head: true }).is("read_at", null) as unknown as Promise<{ count: number | null; error: unknown }>);
    expect(old).toMatchObject({ count: null, error: null });
    expect(seen.filter((x) => x === "HEAD notifications")).toHaveLength(1); // only the old one above
  });
  it("the rendered sidebar shows the page's unread number, expanded and collapsed", async () => {
    const { db } = fakeDb({}, { notifications: rows, header: false });
    for (const collapsed of [false, true]) {
      const h = await layoutSidebar(collapsed, db);
      expect(h).toContain('aria-label="3 unread notifications"');
    }
  });
  it("all read: no badge; more than 99 unread: 99+ (asks for at most 100 rows)", async () => {
    const { unreadNotificationCount } = await import("@/lib/data/badges");
    expect((await unreadNotificationCount(fakeDb({}, { notifications: [note("x", today)] }).db as never)).count).toBe(0);
    const many = Array.from({ length: 150 }, (_, i) => note(`n${i}`, null));
    expect((await unreadNotificationCount(fakeDb({}, { notifications: many, header: false }).db as never)).count).toBe(100);
    const h = await layoutSidebar(false, fakeDb({}, { notifications: many, header: false }).db);
    expect(h).toContain(">99+<");
  });
  it("live updates and the refresh use the same count (provider refresh, sidebar refresh, layout)", () => {
    expect(readFileSync("src/app/(app)/notifications/actions.ts", "utf8")).toContain("unreadNotificationCount(await createClient())");
    expect(readFileSync("src/lib/data/badges.ts", "utf8")).toContain("unreadNotificationCount(supabase)");
    expect(readFileSync("src/lib/data/badges.ts", "utf8")).not.toMatch(/from\("notifications"\)[^;]*head: true/);
  });
  it("an empty total without an error is logged, not shown as a silent zero", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const { loadBadgeCounts } = await import("@/lib/data/badges");
    await loadBadgeCounts(fakeDb({ as_tickets: 3 }, { header: false }).db as never, profile);
    expect(err).toHaveBeenCalledWith(expect.stringContaining("[badges] tickets count came back empty"));
    err.mockRestore();
  });
});
