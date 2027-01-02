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
function fakeDb(counts: Record<string, number>, opts: { unread?: number; punch?: "in" | "out" | null; fail?: string[]; notifications?: Row[]; me?: string; header?: boolean; anon?: boolean; empty?: boolean } = {}) {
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
      maybeSingle: async () => opts.fail?.includes(table) ? { data: null, error: { message: "denied" }, status: 500 } : ({ data: opts.punch ? { kind: opts.punch, at: "2026-12-30T08:00:00Z" } : null, error: null }),
      then: (ok: (r: unknown) => unknown) => {
        seen.push(head ? `HEAD ${table}` : table);
        const error = opts.fail?.includes(table) ? { message: "denied" } : null;
        if (error) return Promise.resolve(ok({ count: null, data: null, error, status: 500 }));
        // The identity check (own profile row): seen unless the database answers as a visitor.
        if (table === "profiles") return Promise.resolve(ok({ count: null, data: opts.anon ? [] : [{ id: opts.me ?? "me" }], error: null, status: 200 }));
        // A 200 with an empty body (supabase-js: data null, error null).
        if (opts.empty) return Promise.resolve(ok({ count: null, data: null, error: null, status: 200 }));
        // Signed out for the database: every table answers "no rows", no error.
        if (opts.anon) return Promise.resolve(ok({ count: 0, data: [], error: null, status: 200 }));
        if (table === "ta_punches") return Promise.resolve(ok({ count: null, data: opts.punch ? [{ kind: opts.punch }] : [], error: null, status: 200 }));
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
  return {
    seen,
    db: {
      from: query,
      rpc: async () => (opts.fail?.includes("rpc") ? { data: null, error: { message: "denied" }, status: 500 } : opts.empty ? { data: null, error: null } : { data: opts.anon ? 0 : (opts.unread ?? 0), error: null }),
      auth: { getClaims: async () => ({ data: opts.anon ? null : { claims: { sub: opts.me ?? "me" } }, error: null }) },
    },
  };
}

const note = (id: string, read_at: string | null, user_id = "me"): Row => ({ id, user_id, read_at, created_at: `2026-12-30T0${id.length}:00:00Z`, type: "task.assigned", title: id, body: null, link: null });

const profile = { id: "me", first_name: "Shawn", last_name: "Test", email: "x@example.com", role: "admin", status: "active" } as unknown as Profile;

// The real providers (children passed the createElement way).
const Unread = UnreadProvider as ComponentType<{ userId?: string; initial: number | null; children?: ReactNode }>;
const Notifications = NotificationsProvider as ComponentType<{ userId: string; initial: number | null; children?: ReactNode }>;

/** The opening <a …> tag of a menu link. */
const link = (html: string, href: string) => html.match(new RegExp(`<a[^>]*href="${href}"[^>]*>`))?.[0] ?? "";

async function layoutSidebar(collapsed: boolean, db: ReturnType<typeof fakeDb>["db"], who: Profile = profile) {
  const { loadBadgeCounts } = await import("@/lib/data/badges");
  const c = await loadBadgeCounts(db as never, who);
  // Same nesting and props as src/app/(app)/layout.tsx.
  return renderToStaticMarkup(
    createElement(
      Unread,
      { userId: who.id, initial: c.unread },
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
    for (const [href, n] of [["/notifications", "5"], ["/chats", "4"], ["/aftersales", "3"], ["/materials", "2"]]) expect(h).toMatch(new RegExp(`data-badge="${href}"[^>]*>${n}<`));
    expect(h).toContain('aria-label="punched in"');
  });
  it("a failing source shows no badge, is logged, and doesn't take the others down", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const { db } = fakeDb(counts, { unread: 4, fail: ["notifications"] });
    const h = await layoutSidebar(false, db);
    expect(h).not.toMatch(/aria-label="\d+ unread notifications"/);
    expect(link(h, "/notifications")).toContain('data-count="0"');
    expect(h).toContain('aria-label="3 tickets for you"');
    expect(err).toHaveBeenCalledWith(expect.stringContaining("[badges] notifications failed: status 500, denied (layout, user me)"));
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
    expect(readFileSync("src/app/(app)/layout.tsx", "utf8")).toContain('loadBadgeCounts(supabase, profile, "layout")');
    expect(readFileSync("src/app/(app)/badge-actions.ts", "utf8")).toContain('loadBadgeCounts(await createClient(), me, "refresh")');
    expect(readFileSync("src/components/layout/sidebar.tsx", "utf8")).toContain("refreshBadges(shown)");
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
    expect(readFileSync("src/app/(app)/notifications/actions.ts", "utf8")).toContain("unreadNotificationCount(supabase)");
    expect(readFileSync("src/lib/data/badges.ts", "utf8")).toContain("unreadNotificationCount(supabase)");
    expect(readFileSync("src/lib/data/badges.ts", "utf8")).not.toMatch(/from\("notifications"\)[^;]*head: true/);
  });
  it("an empty total without an error is logged, not shown as a silent zero", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const { loadBadgeCounts } = await import("@/lib/data/badges");
    await loadBadgeCounts(fakeDb({ as_tickets: 3 }, { empty: true }).db as never, profile);
    expect(err).toHaveBeenCalledWith(expect.stringContaining("[badges] tickets came back empty (status 200) (layout, user me)"));
    err.mockRestore();
  });
});

describe("badges never drop to 0 on an unproven answer (5E)", () => {
  it("database not seeing the person (session lost): every count unknown, logged — not 0", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const { loadBadgeCounts } = await import("@/lib/data/badges");
    const c = await loadBadgeCounts(fakeDb({ as_tickets: 3 }, { anon: true }).db as never, profile, "refresh");
    expect(c).toEqual({ unread: null, notifications: null, newRequests: null, ticketCount: null, punchedIn: null, inboxActions: null, workOverdue: null, tendersToDecide: null, followUpsDue: null, dataQuality: null });
    expect(err).toHaveBeenCalledWith(expect.stringContaining("[badges] all counts the database doesn't see you as signed in (answers as a visitor) (refresh, user me)"));
    err.mockRestore();
  });
  it("an empty answer (no rows, no error) is unknown, logged with where it ran", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const { loadBadgeCounts } = await import("@/lib/data/badges");
    const c = await loadBadgeCounts(fakeDb({}, { empty: true }).db as never, profile, "refresh");
    expect(c.notifications).toBeNull();
    expect(c.unread).toBeNull();
    expect(c.ticketCount).toBeNull();
    expect(c.punchedIn).toBeNull();
    expect(err).toHaveBeenCalledWith(expect.stringContaining("[badges] notifications came back empty (status 200) (refresh, user me)"));
    err.mockRestore();
  });
  it("a failed query is unknown and logged with its status", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const { loadBadgeCounts } = await import("@/lib/data/badges");
    const c = await loadBadgeCounts(fakeDb({ as_tickets: 3 }, { fail: ["as_tickets"] }).db as never, profile, "layout");
    expect(c.ticketCount).toBeNull();
    expect(err).toHaveBeenCalledWith(expect.stringContaining("[badges] tickets failed: status 500, denied (layout, user me)"));
    err.mockRestore();
  });
  it("merge: a proven number (0 included) replaces; unknown keeps what is shown", async () => {
    const { mergeBadges } = await import("@/lib/badges");
    const shown = { newRequests: 1, ticketCount: 3, punchedIn: true };
    expect(mergeBadges(shown, { newRequests: null, ticketCount: null, punchedIn: null })).toEqual(shown);
    expect(mergeBadges(shown, { newRequests: 0 })).toEqual({ ...shown, newRequests: 0 });
    expect(mergeBadges(shown, { ticketCount: 5, punchedIn: false })).toEqual({ newRequests: 1, ticketCount: 5, punchedIn: false });
  });
  const ZERO = { unread: 0, notifications: 0, newRequests: 0, ticketCount: 0, punchedIn: false as boolean };
  it("lifecycle: open with counts → open Notifications (refresh fails) → away and back (refresh empty) → reload (server unknown)", async () => {
    const { mergeBadges, recallBadges, rememberBadges } = await import("@/lib/badges");
    const store = new Map<string, string>();
    vi.stubGlobal("sessionStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) });
    const { loadBadgeCounts } = await import("@/lib/data/badges");
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    // 1. App opens: layout counts are proven and remembered for the tab.
    let shown = mergeBadges(ZERO, await loadBadgeCounts(fakeDb({ material_requests: 1, as_tickets: 3, notifications: 0 }, { unread: 2, punch: "in", notifications: [note("a", null), note("bb", null)] }).db as never, profile));
    rememberBadges("me", shown);
    expect(shown).toEqual({ unread: 2, notifications: 2, newRequests: 1, ticketCount: 3, punchedIn: true });
    // 2. Open Notifications: the refresh fails everywhere — nothing disappears.
    shown = mergeBadges(shown, await loadBadgeCounts(fakeDb({}, { fail: ["notifications", "material_requests", "as_tickets", "ta_punches", "rpc"] }).db as never, profile, "refresh"));
    expect(shown).toEqual({ unread: 2, notifications: 2, newRequests: 1, ticketCount: 3, punchedIn: true });
    // 3. Away and back: the refresh answers empty, or as a visitor — still nothing disappears.
    shown = mergeBadges(shown, await loadBadgeCounts(fakeDb({}, { empty: true }).db as never, profile, "refresh"));
    shown = mergeBadges(shown, await loadBadgeCounts(fakeDb({}, { anon: true }).db as never, profile, "refresh"));
    expect(shown).toEqual({ unread: 2, notifications: 2, newRequests: 1, ticketCount: 3, punchedIn: true });
    // 4. Hard reload while the server can't prove counts: the tab's last proven counts come back.
    const reload = await loadBadgeCounts(fakeDb({}, { empty: true }).db as never, profile, "layout");
    expect(mergeBadges(ZERO, { ...recallBadges("me"), ...Object.fromEntries(Object.entries(reload).filter(([, v]) => v !== null)) })).toEqual({ unread: 2, notifications: 2, newRequests: 1, ticketCount: 3, punchedIn: true });
    // 5. The server proves 0 (all read): the badge goes.
    shown = mergeBadges(shown, await loadBadgeCounts(fakeDb({ material_requests: 1, as_tickets: 3 }, { unread: 2, punch: "in", notifications: [note("a", "2026-12-30T09:00:00Z")] }).db as never, profile, "refresh"));
    expect(shown.notifications).toBe(0);
    expect(recallBadges("someone-else")).toEqual({});
    err.mockRestore();
    vi.unstubAllGlobals();
  });
  it("wiring: the providers and sidebar only take proven numbers; the page never shows more unread than the badge", () => {
    const src = (f: string) => readFileSync(f, "utf8");
    expect(src("src/components/notifications/notifications-provider.tsx")).toContain('typeof res.data === "number"');
    expect(src("src/components/chat/unread-provider.tsx")).toContain('typeof res.data === "number"');
    expect(src("src/components/layout/sidebar.tsx")).toContain("mergeBadges(now,");
    expect(src("src/components/notifications/notifications-list.tsx")).toContain("atLeast(onScreen)");
    expect(src("src/app/(app)/chats/actions.ts")).toContain('if (data == null) return fail("EMPTY")');
  });
});

