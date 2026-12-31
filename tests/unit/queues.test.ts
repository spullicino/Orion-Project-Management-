import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { activeHref, isActive, moreNav, phoneActiveTab, sidebarGroups, type Access } from "@/components/layout/nav-items";
import { litHref } from "@/components/layout/sidebar";
import { noMatchState, SEARCH_PLACEHOLDER } from "@/components/layout/search";
import { AttentionList } from "@/components/work/attention-list";
import { WorkList } from "@/components/work/work-list";
import { healthSummary } from "@/lib/health";
import {
  ageText,
  attentionCounts,
  groupWork,
  inboxSectionOf,
  inboxTypeOf,
  inScope,
  overdueCount,
  pickScope,
  sortAttention,
  workGroup,
  type AttentionItem,
  type WorkItem,
} from "@/lib/work";

// Prompt 7: My Work, Inbox and Needs attention.
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ usePathname: () => "/work", useRouter: () => ({ push: () => {}, refresh: () => {} }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({}) }));
vi.mock("@/app/(app)/badge-actions", () => ({ refreshBadges: async () => ({ ok: false, error: "test" }) }));
vi.mock("@/app/(app)/notifications/actions", () => ({ loadNotificationCount: async () => ({ ok: false, error: "test" }), markNotificationsRead: async () => ({ ok: true }) }));
vi.mock("@/app/(app)/chats/actions", () => ({ loadUnreadTotal: async () => ({ ok: false, error: "test" }) }));
vi.mock("@/components/pwa/refresh", () => ({ RefreshButton: () => null }));

const TODAY = "2026-12-31";
const NOW = Date.parse("2026-12-31T10:00:00Z");
const src = (f: string) => readFileSync(f, "utf8");
const item = (over: Partial<WorkItem>): WorkItem => ({
  key: over.key ?? Math.random().toString(36),
  type: "task",
  title: "Thing",
  context: null,
  due: null,
  overdue: false,
  status: "Open",
  owner: "me",
  ownerName: "You",
  action: { label: "Open", href: "/x" },
  ...over,
});

describe("My Work: groups by the Malta day", () => {
  it("Overdue (by the record's own rule), Today, Next 7 days, No date, Later", () => {
    expect(workGroup(item({ due: "2026-12-30", overdue: true }), TODAY)).toBe("overdue");
    expect(workGroup(item({ due: TODAY }), TODAY)).toBe("today");
    expect(workGroup(item({ due: "2027-01-07" }), TODAY)).toBe("week");
    expect(workGroup(item({ due: "2027-01-08" }), TODAY)).toBe("later");
    expect(workGroup(item({ due: null }), TODAY)).toBe("nodate");
    // 23:30 UTC on the 31st is already 1 January in Malta.
    expect(workGroup(item({ due: "2026-12-31T23:30:00Z", timed: true }), TODAY)).toBe("week");
    // A ticket past its time but paused (not overdue by its rule) stays in Today.
    expect(workGroup(item({ due: "2026-12-30T09:00:00Z", timed: true, overdue: false }), TODAY)).toBe("today");
  });
  it("groups keep the order and only appear with rows; the badge is the Overdue group", () => {
    const rows = [item({ due: "2027-01-03" }), item({ due: "2026-12-01", overdue: true }), item({ due: null }), item({ due: TODAY }), item({ due: "2026-12-20", overdue: true })];
    const g = groupWork(rows, TODAY);
    expect(g.map((x) => x.key)).toEqual(["overdue", "today", "week", "nodate"]);
    expect(g[0].items.map((i) => i.due)).toEqual(["2026-12-01", "2026-12-20"]);
    expect(overdueCount(rows, TODAY)).toBe(g[0].items.length);
  });
  it("scopes: Mine = any of its people is me; crew = me or my crew; All = everything", () => {
    const rows = [item({ owner: "me" }), item({ owner: "ann", owners: ["ann", "me"] }), item({ owner: "bob" }), item({ owner: "zed" })];
    expect(inScope(rows, "mine", "me", new Set()).length).toBe(2);
    expect(inScope(rows, "crew", "me", new Set(["bob"])).length).toBe(3);
    expect(inScope(rows, "all", "me", new Set()).length).toBe(4);
    expect(pickScope("crew", false)).toBe("mine");
    expect(pickScope("crew", true)).toBe("crew");
  });
  it("every row: type, title, context, due, status, owner and one action that opens the record", () => {
    const html = renderToStaticMarkup(
      createElement(WorkList, {
        items: [item({ type: "ticket", title: "#12 Leak", context: "Acme · HQ", due: "2026-12-30T08:00:00Z", timed: true, overdue: true, status: "Assigned", ownerName: "Tina", action: { label: "Start", href: "/aftersales/tickets/12" } })],
        today: TODAY,
        nowMs: NOW,
        showOwner: true,
      }),
    );
    for (const s of ["Ticket", "#12 Leak", "Acme · HQ", "Was due Wed 30 Dec 09:00", "Assigned", "Tina", ">Start<", 'href="/aftersales/tickets/12"', 'data-group="work-overdue" data-count="1"']) expect(html).toContain(s);
    // Phones: a full-width 44px action; computers: dense columns.
    expect(html).toContain("w-full md:w-auto");
    expect(html).toContain("md:grid-cols-[7.5rem_minmax(0,1fr)_8.5rem_9rem_8rem_7.5rem]");
  });
  it("the loader reuses the existing records and screens (no parallel task or ticket system)", () => {
    const l = src("src/lib/data/work.ts");
    for (const s of ['rpc("get_my_tasks")', 'rpc("get_general_tasks"', '.from("as_tickets")', "loadBookings(", "loadMaintList(", 'rpc("get_material_requests"', '.from("ta_leave_requests")', '.from("personal_todos")'])
      expect(l).toContain(s);
    for (const s of ["/projects/${t.projectId}/board?task=", "/my-tasks?general=", "/aftersales/tickets/", "/aftersales/maintenance/", "/materials?request=", "/attendance/leave#to-approve", "/admin#pending"]) expect(l).toContain(s);
    // A task in a "done" column isn't open work (Today uses the same rule).
    expect(l).toContain("!t.status?.is_done");
    expect(src("src/lib/data/today.ts")).toContain("!t.completed_at && !t.status?.is_done");
  });
});

describe("Needs attention", () => {
  const a = (over: Partial<AttentionItem>): AttentionItem => ({ key: Math.random().toString(36), kind: "to-order", title: "x", context: null, since: null, href: "/x", action: "Open", ...over });
  it("worst first, then the oldest", () => {
    const rows = sortAttention([
      a({ key: "order-new", kind: "to-order", since: "2026-12-31T09:00:00Z" }),
      a({ key: "late-ticket", kind: "overdue-ticket", since: "2026-12-30T09:00:00Z" }),
      a({ key: "order-old", kind: "to-order", since: "2026-12-20T09:00:00Z" }),
      a({ key: "urgent-order", kind: "to-order", since: "2026-12-31T09:30:00Z", severity: "high" }),
      a({ key: "update", kind: "missing-update", since: TODAY }),
    ]);
    expect(rows.map((r) => r.key)).toEqual(["late-ticket", "urgent-order", "order-old", "order-new", "update"]);
  });
  it("the age is always shown, in plain words", () => {
    expect(ageText("2026-12-31T09:48:00Z", NOW)).toBe("12 min");
    expect(ageText("2026-12-31T05:00:00Z", NOW)).toBe("5 h");
    expect(ageText("2026-12-28", NOW)).toBe("3 days");
    const html = renderToStaticMarkup(createElement(AttentionList, { items: [a({ kind: "overdue-task", since: "2026-12-28", title: "Fix" })], nowMs: NOW }));
    expect(html).toContain("Overdue 3 days");
    expect(html).toContain('data-severity="high"');
  });
  it("each chip's count is the list it opens", () => {
    const rows = [a({ kind: "unassigned" }), a({ kind: "unassigned" }), a({ kind: "sync" })];
    expect(attentionCounts(rows).map((c) => `${c.key}=${c.count}`)).toEqual(["unassigned=2", "sync=1"]);
    expect(src("src/app/(app)/attention/page.tsx")).toContain("kind ? data.items.filter((i) => i.kind === kind) : data.items");
  });
  it("role-filtered: technicians see theirs (and unassigned tickets); managers what they look after", () => {
    const l = src("src/lib/data/work.ts");
    expect(l).toContain("if (!everyone) q = q.or(`assigned_to.eq.${me.id},assigned_to.is.null`)");
    expect(l).toContain("(manager || m.requested_by?.id === me.id)");
    expect(l).toContain('(everyone || p.user_id === me.id)');
    // Sync failures live on the phone: read there.
    expect(src("src/components/work/sync-attention.tsx")).toContain("useOutbox()");
  });
});

describe("Inbox", () => {
  it("sections: mentions, updates; decisions already shown live aren't repeated", () => {
    expect(inboxSectionOf("mention")).toBe("mentions");
    expect(inboxSectionOf("ticket.sla")).toBe("updates");
    expect(inboxSectionOf("leave.request")).toBeNull();
    expect(inboxTypeOf("booking.moved")).toBe("tickets");
    expect(inboxTypeOf("attendance.fix")).toBe("attendance");
  });
  it("Action required comes from live records (read isn't done); mentions/updates mark read", () => {
    const v = src("src/components/work/inbox-view.tsx");
    expect(v).toContain("a.clears"); // "Clears when it's decided"
    expect(v).not.toMatch(/markNotificationsRead\([^)]*a\./);
    expect(v).toContain("markNotificationsRead(ids)");
    expect(src("src/lib/data/work.ts")).toContain('eq("status", "pending")');
  });
});

describe("Badges: Inbox decisions, My Work overdue — proven or unknown", () => {
  it("counted by the pages' own loaders; a source that fails makes the badge unknown, not smaller", () => {
    const b = src("src/lib/data/badges.ts");
    expect(b).toContain('queue("inbox actions", async () => loadInboxActions(');
    expect(b).toContain('loadMyWork(supabase, profile, await levels, Date.now(), "mine", { lite: true }), (r) => overdueCount(r.items, r.today)');
    expect(b).toContain("r.failed.length ? { count: null");
    const s = src("src/components/layout/sidebar.tsx");
    expect(s).toContain('if (href === "/inbox") return { count: badges.inboxActions');
    expect(s).toContain("inboxActions: c.inboxActions, workOverdue: c.workOverdue");
  });
});

describe("Navigation", () => {
  const TECH: Access = { role: "technician" };
  const ADMIN: Access = { role: "admin", aftersales: true, attendance: true };
  it("the three queues sit under Today in the sidebar and top the phone More menu", () => {
    expect(sidebarGroups(TECH)[0].items.map((i) => i.href)).toEqual(["/home", "/inbox", "/work", "/attention", "/notifications", "/daily-update"]);
    // 7B: phones keep My Tasks in More, next to My Work.
    expect(moreNav(TECH).slice(0, 4).map((i) => i.label)).toEqual(["Inbox", "My Work", "My Tasks", "Needs attention"]);
  });
  it("My Tasks pages light My Work", () => {
    expect(isActive("/my-tasks", "/work")).toBe(true);
    expect(activeHref("/my-tasks", sidebarGroups(ADMIN).flatMap((g) => g.items.map((i) => i.href)))).toBe("/work");
  });
  it("More is lit on its sub-pages (Admin → Activity, a leave page); none on Notifications", () => {
    expect(phoneActiveTab("/admin/activity", ADMIN)).toBe("more");
    expect(phoneActiveTab("/attendance/leave", ADMIN)).toBe("more");
    expect(phoneActiveTab("/inbox", ADMIN)).toBe("more");
    expect(phoneActiveTab("/aftersales/maintenance/1", ADMIN)).toBe("aftersales");
    expect(phoneActiveTab("/home", ADMIN)).toBe("today");
    expect(phoneActiveTab("/notifications", ADMIN)).toBeNull();
  });
  it("one lit item while a page loads (the clicked one), back to the current page after", () => {
    const hrefs = ["/home", "/inbox", "/work"];
    expect(litHref("/home", hrefs, { href: "/work", from: "/home" })).toBe("/work");
    expect(litHref("/inbox", hrefs, { href: "/work", from: "/home" })).toBe("/inbox"); // Back / elsewhere: stale
    expect(litHref("/home", hrefs, null)).toBe("/home");
  });
});

describe("Carried fixes", () => {
  it("search: a clear empty state; a placeholder that fits a phone", () => {
    expect(noMatchState({ tooShort: true, busy: false, answered: false })).toBe("short");
    expect(noMatchState({ tooShort: false, busy: true, answered: false })).toBe("searching");
    expect(noMatchState({ tooShort: false, busy: false, answered: false })).toBe("searching");
    expect(noMatchState({ tooShort: false, busy: false, answered: true })).toBe("none");
    expect(SEARCH_PLACEHOLDER.length).toBeLessThanOrEqual(28);
  });
  it("one word for past its date: Overdue (project health: overdue or held up)", () => {
    expect(healthSummary({ level: "red", red: 2, amber: 0, open: 3, past_end: false } as never)).toBe("2 overdue or held up");
    expect(src("src/components/materials/materials-view.tsx")).not.toMatch(/>Late<|"late">Late|\} late</);
    expect(src("src/components/today/team-day.tsx")).toContain("Materials overdue (waiting for parts)");
  });
  it("days are Malta days (no server/browser-local or UTC day)", () => {
    expect(src("src/components/aftersales/ticket-list.tsx")).toContain("todayISO(d) === todayISO()");
    expect(src("src/app/(app)/daily-update/actions.ts")).toContain("addDays(todayISO(), 1)");
    expect(src("src/lib/board.ts")).toContain('timeZone: "Europe/Malta"');
  });
});
