import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { moreNav, sidebarGroups } from "@/components/layout/nav-items";
import { pickShow } from "@/components/materials/materials-view";
import { MyDayView } from "@/components/today/my-day";
import { CompanyDayView, CrewDayView } from "@/components/today/team-day";
import { TICKET_VIEWS } from "@/lib/aftersales";
import type { MyDay, TeamDay } from "@/lib/data/today";
import {
  actionable,
  crewState,
  findClashes,
  isDueSoon,
  isOverdue,
  mapsLink,
  notPosted,
  orderToday,
  pickView,
  telLink,
  ticketBuckets,
  todayViews,
  upNext,
  type TicketLite,
  type TodayItem,
} from "@/lib/today";
import type { AppRole } from "@/types/database";

// Prompt 6: one Today home, role-aware; every number opens a filtered list.
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ usePathname: () => "/home", useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {} }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@/app/(app)/attendance/actions", () => ({ punch: async () => ({ ok: false, error: "test" }), acknowledgeAttendanceNotice: async () => ({ ok: true }) }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({}) }));

const NOW = Date.parse("2026-12-31T10:30:00Z"); // 11:30 in Malta
const src = (f: string) => readFileSync(f, "utf8");

describe("views over the existing roles (no new roles)", () => {
  it("technician and basic: My day only; manager: Crew then My day; admin: Company, Crew, My day", () => {
    expect(todayViews("basic")).toEqual(["mine"]);
    expect(todayViews("technician")).toEqual(["mine"]);
    expect(todayViews("manager")).toEqual(["crew", "mine"]);
    expect(todayViews("admin")).toEqual(["company", "crew", "mine"]);
  });
  it("?view= only switches to a view this person may see", () => {
    expect(pickView("technician", "company")).toBe("mine");
    expect(pickView("manager", "company")).toBe("crew");
    expect(pickView("manager", "mine")).toBe("mine");
    expect(pickView("admin", null)).toBe("company");
    expect(pickView("admin", "crew")).toBe("crew");
  });
});

const item = (over: Partial<TodayItem>): TodayItem => ({ key: Math.random().toString(), kind: "task", title: "x", start: null, end: null, href: "/x", ...over });

describe("my day: ordered work", () => {
  const items = [
    item({ key: "due", title: "B due" }),
    item({ key: "late", title: "Late task", overdue: true }),
    item({ key: "v2", kind: "visit", start: "2026-12-31T13:00:00Z", end: "2026-12-31T14:00:00Z" }),
    item({ key: "v1", kind: "visit", start: "2026-12-31T08:00:00Z", end: "2026-12-31T09:00:00Z" }),
    item({ key: "a", title: "A due" }),
  ];
  it("visits by time, then overdue, then the rest due today", () => {
    expect(orderToday(items).map((i) => i.key)).toEqual(["v1", "v2", "late", "a", "due"]);
  });
  it("up next: the first booked visit that hasn't finished (done and past ones are skipped)", () => {
    expect(upNext(items, NOW)?.key).toBe("v2");
    expect(upNext([...items, item({ key: "now", kind: "visit", start: "2026-12-31T10:00:00Z", end: "2026-12-31T11:00:00Z" })], NOW)?.key).toBe("now");
    expect(upNext([item({ key: "d", kind: "visit", start: "2026-12-31T11:00:00Z", end: "2026-12-31T12:00:00Z", done: true })], NOW)).toBeNull();
    expect(upNext([item({})], NOW)).toBeNull();
  });
  it("Navigate and Call links", () => {
    expect(mapsLink("12 Republic Street, Valletta")).toBe("https://www.google.com/maps/search/?api=1&query=12%20Republic%20Street%2C%20Valletta");
    expect(telLink("+356 7900 1234")).toBe("tel:+35679001234");
  });
});

const t = (over: Partial<TicketLite>): TicketLite => ({ status: "assigned", assigned_to: "me", visit_at: null, first_response_at: "x", first_response_due: null, resolve_due: null, paused_since: null, ...over });
const h = (n: number) => new Date(NOW + n * 3600000).toISOString();

describe("tickets: the same rules as the Aftersales views", () => {
  it("overdue, due soon, unassigned, not scheduled, waiting", () => {
    const rows = [
      t({ resolve_due: h(-1) }), // overdue
      t({ resolve_due: h(2), visit_at: h(3) }), // due soon, booked
      t({ first_response_at: null, first_response_due: h(1), resolve_due: h(50), assigned_to: null, status: "new" }), // due soon, unassigned
      t({ resolve_due: h(-1), paused_since: h(-2) }), // paused: not overdue
      t({ status: "waiting" }),
      t({ status: "resolved", assigned_to: null }), // closed: not counted
    ];
    expect(ticketBuckets(rows, NOW)).toEqual({ open: 5, unassigned: 1, unscheduled: 2, waiting: 1, overdue: 1, dueSoon: 2 });
    expect(isOverdue(rows[0], NOW)).toBe(true);
    expect(isDueSoon(rows[0], NOW)).toBe(false);
  });
  it("the Aftersales list has the Not scheduled and Due soon views Today links to", () => {
    expect(TICKET_VIEWS.map((v) => v.value)).toEqual(expect.arrayContaining(["unassigned", "unscheduled", "due_soon", "overdue", "waiting"]));
    const data = src("src/lib/data/aftersales.ts");
    expect(data).toContain('f.view === "unscheduled"');
    expect(data).toContain("isDueSoon(t, nowMs)");
  });
  it("Material requests open already filtered from ?show=", () => {
    expect(pickShow("new")).toBe("requested"); // Prompt 8: the "Requested" saved view
    expect(pickShow("late")).toBe("late");
    expect(pickShow("nonsense")).toBe("open");
    expect(pickShow(null)).toBe("open");
  });
});

describe("schedule and crew", () => {
  const b = (id: string, from: number, to: number, people: string[], status = "booked") => ({ id, starts_at: h(from), ends_at: h(to), people, status });
  it("clashes: the same technician twice at once; back-to-back is fine", () => {
    const r = findClashes([b("a", 1, 3, ["tom"]), b("b", 2, 4, ["tom"]), b("c", 4, 5, ["tom"]), b("d", 2, 4, ["tina"]), b("e", 2, 3, ["tina"], "cancelled")]);
    expect([...r.ids].sort()).toEqual(["a", "b"]);
    expect(r.firstDay).toBe("2026-12-31");
  });
  it("crew: in now, forgot, away from project, not in (leave excluded)", () => {
    const people = ["a", "b", "c", "d", "e"].map((id) => ({ id }));
    const last = [
      { user_id: "a", kind: "in" as const, at: h(-2), project_id: "p", project_place: "at_project" },
      { user_id: "b", kind: "in" as const, at: h(-1), project_id: "p", project_place: "away_from_project" },
      { user_id: "c", kind: "in" as const, at: h(-40), project_id: null },
    ];
    expect(crewState(people, last, ["e"], NOW)).toEqual({ inNow: 2, forgot: 1, away: 1, notIn: 1, onLeave: 1 });
  });
  it("people who haven't posted: once each, and posting on any project counts", () => {
    const p = (user_id: string, posted: boolean) => ({ user_id, posted, first_name: user_id, last_name: "" });
    const rows = [
      { project: { name: "A" }, people: [p("tina", false), p("tom", true)] },
      { project: { name: "B" }, people: [p("tina", false), p("tom", false), p("ben", false)] },
    ];
    expect(notPosted(rows).map((x) => [x.user_id, x.projects])).toEqual([["tina", ["A", "B"]], ["ben", ["B"]]]);
  });
  it("only rows with something in them, worst first", () => {
    const r = actionable([
      { key: "i", label: "", count: 3, href: "/i", tone: "info" },
      { key: "zero", label: "", count: 0, href: "/z", tone: "bad" },
      null,
      { key: "w", label: "", count: 1, href: "/w", tone: "warn" },
      { key: "b", label: "", count: 2, href: "/b", tone: "bad" },
    ]);
    expect(r.map((x) => x.key)).toEqual(["b", "w", "i"]);
  });
});

// ---------------------------------------------------------------------------
// Rendered views
// ---------------------------------------------------------------------------
const team = (over: Partial<TeamDay> = {}): TeamDay => ({
  today: "2026-12-31",
  tickets: { open: 6, unassigned: 1, unscheduled: 2, waiting: 1, overdue: 1, dueSoon: 0 },
  bookings: { today: 2, clashes: 2, clashDay: "2027-01-01", nobody: 0, nobodyDay: null },
  crew: { inNow: 3, forgot: 1, away: 0, notIn: 2, onLeave: 1 },
  updates: { posted: 1, missing: [{ user_id: "tina", first_name: "Tina", last_name: "Camilleri", email: null, posted: false, projects: ["Valletta"] }] },
  materials: { open: 2, waiting: 2, late: 0 },
  projects: [],
  maintenance: { overdue: 0, undated: 1 },
  approvals: { people: 1, leave: 0, fixes: 0 },
  recent: [{ id: "n1", title: "New ticket OGT-1078", body: "Emergency lights", link: "/aftersales/tickets/1078", created_at: new Date(NOW - 120000).toISOString(), read_at: null }],
  ...over,
});
const order = (html: string) => [...html.matchAll(/data-today-section="([^"]+)"/g)].map((m) => m[1]);
const rows = (html: string) => [...html.matchAll(/<a[^>]*data-today-row="([^"]+)"[^>]*>/g)].map((m) => m[1]);
/** Every number on screen is a link (rows, tiles and the crew count). */
const numbersAreLinks = (html: string) => {
  for (const m of html.matchAll(/<(\w+)[^>]*data-count="\d+"[^>]*>/g)) if (m[1] !== "a" && m[1] !== "details") return false;
  return true;
};

describe("Crew view (managers)", () => {
  const html = renderToStaticMarkup(createElement(CrewDayView, { day: team() }));
  it("dispatch, crew, blockers, today's board — in that order", () => {
    expect(order(html)).toEqual(["dispatch", "crew", "blockers", "board"]);
  });
  it("exceptions only: zero rows (nobody booked, away, due soon, late materials) are left out", () => {
    // 16B: waiting material requests (nobody has acted) are a blocker for managers too, as on the admin view.
    expect(rows(html)).toEqual(["unassigned", "clashes", "unscheduled", "forgot", "not-in", "overdue", "materials-new", "waiting"]);
    expect(html).not.toContain('data-today-row="nobody"');
    expect(html).not.toContain('data-today-row="away"');
  });
  it("every number opens its filtered list", () => {
    expect(numbersAreLinks(html)).toBe(true);
    expect(html).toContain('href="/aftersales?view=unassigned"');
    expect(html).toContain('href="/aftersales?view=unscheduled"');
    expect(html).toContain('href="/schedule?view=day&amp;date=2027-01-01"');
    expect(html).toContain('href="/attendance/team#forgot"');
  });
  it("people who haven't posted: one collapsed row with the count, names inside", () => {
    expect(html).toMatch(/<details[^>]*data-today-row="not-posted"[^>]*data-count="1"/);
    expect(html).not.toMatch(/<details[^>]*open/);
    expect(html).toContain("1 person hasn&#x27;t posted today&#x27;s update");
  });
  it("all clear: a quiet line, not a card of zeros", () => {
    const calm = renderToStaticMarkup(
      createElement(CrewDayView, {
        day: team({ tickets: { open: 0, unassigned: 0, unscheduled: 0, waiting: 0, overdue: 0, dueSoon: 0 }, bookings: { today: 0, clashes: 0, clashDay: null, nobody: 0, nobodyDay: null }, crew: { inNow: 0, forgot: 0, away: 0, notIn: 0, onLeave: 0 }, updates: { posted: 0, missing: [] }, materials: { open: 2, waiting: 0, late: 0 } }),
      }),
    );
    expect(rows(calm)).toEqual([]);
    // 6B: empty sections fold into one "All clear" line after the numbers.
    expect(order(calm)).toEqual(["board"]);
    expect(calm).toMatch(/data-today-clear="dispatch crew blockers"/);
    expect(calm).toContain("every ticket has someone and a visit");
  });
});

describe("Company view (administrators)", () => {
  const html = renderToStaticMarkup(createElement(CompanyDayView, { day: team(), nowMs: NOW }));
  it("needs decision, at risk, today's operation, recently changed — in that order", () => {
    expect(order(html)).toEqual(["decisions", "risk", "operation", "recent"]);
  });
  it("decisions before risks; metrics after both; numbers are links", () => {
    expect(rows(html)).toEqual(["unassigned", "forgot", "people", "materials-new", "overdue", "clashes", "maint-undated", "waiting"]);
    expect(html.indexOf('data-today-section="operation"')).toBeGreaterThan(html.indexOf('data-today-row="not-posted"'));
    expect(numbersAreLinks(html)).toBe(true);
    expect(html).toContain('href="/materials?show=new"');
    expect(html).toContain('href="/aftersales/tickets/1078"');
  });
});

const myDay = (over: Partial<MyDay> = {}): MyDay => ({
  today: "2026-12-31",
  lastPunch: { kind: "in", at: new Date(NOW - 3600000).toISOString() } as MyDay["lastPunch"],
  allocation: { name: "Valletta Office Fit-out", color: "#2563eb" },
  updateProject: null,
  items: orderToday([
    item({ key: "v", kind: "visit", title: "Air conditioning", start: h(1), end: h(3), customer: "Harbour Holdings", site: "Head office", address: "12 Republic Street", phone: "+356 7900 1234", href: "/aftersales/tickets/1076" }),
    item({ key: "t", title: "Electrical first fix", href: "/projects/p/board?task=t" }),
  ]),
  unscheduled: [{ number: 1077, subject: "Inverter fault", customer: "Sunrise", site: null }],
  undatedTasks: 1,
  laterTasks: 0,
  update: null,
  ...over,
});

describe("My day (technicians)", () => {
  const html = renderToStaticMarkup(createElement(MyDayView, { day: myDay(), userId: "me", nowMs: NOW, noticeSeen: true, attendance: true, aftersales: true }));
  it("punch, up next, today, assigned not scheduled, daily update — in that order", () => {
    expect(order(html)).toEqual(["punch", "next", "today", "unscheduled", "update"]);
  });
  it("one-tap punch, with the project I'm on", () => {
    expect(html).toContain("Punch out");
    expect(html).toContain('data-today="allocation"');
  });
  it("up next has Navigate, Call and Open job", () => {
    expect(html).toContain('href="https://www.google.com/maps/search/?api=1&amp;query=12%20Republic%20Street"');
    expect(html).toContain('href="tel:+35679001234"');
    expect(html).toMatch(/href="\/aftersales\/tickets\/1076"[^>]*>.*Open job/);
  });
  it("daily update due / posted", () => {
    expect(html).toContain('data-posted="no"');
    const posted = renderToStaticMarkup(createElement(MyDayView, { day: myDay({ update: { id: "u", created_at: h(-1), project_id: null } }), userId: "me", nowMs: NOW, noticeSeen: true, attendance: true, aftersales: true }));
    expect(posted).toContain('data-posted="yes"');
    // Basic users don't post updates: no section.
    const basic = renderToStaticMarkup(createElement(MyDayView, { day: myDay({ update: undefined }), userId: "me", nowMs: NOW, noticeSeen: true, attendance: false, aftersales: false }));
    expect(order(basic)).toEqual(["today", "unscheduled"]);
  });
});

describe("Home and Team overview merged", () => {
  it("Team overview is gone from the menus; /overview redirects to Today", () => {
    for (const role of ["basic", "technician", "manager", "admin"] as AppRole[]) {
      const hrefs = [...sidebarGroups({ role, aftersales: true, attendance: true }).flatMap((g) => g.items.map((i) => i.href)), ...moreNav({ role, aftersales: true, attendance: true }).map((i) => i.href)];
      expect(hrefs).not.toContain("/overview");
    }
    expect(src("next.config.ts")).toMatch(/source: "\/overview", destination: "\/home"/);
  });
  it("one name: Today in the computer menu and on the phone tab", () => {
    expect(sidebarGroups({ role: "technician" })[0].items[0]).toMatchObject({ href: "/home", label: "Today" });
  });
  it("the new-material-requests count moved with it, to Material requests", () => {
    expect(src("src/components/layout/sidebar.tsx")).toContain('href === "/materials") return { count: badges.newRequests');
    expect(src("src/components/layout/bottom-tabs.tsx")).toContain('item.href === "/materials" && <CountBadge count={newRequests}');
  });
  it("notification project marker is an upright tag, not a round dot like unread", () => {
    const list = src("src/components/notifications/notifications-list.tsx");
    expect(list).toContain("<ProjectTag name={project}");
    expect(src("src/components/today/today-parts.tsx")).toMatch(/className="h-3 w-1 shrink-0 rounded-sm" style=\{\{ background: color \}\} data-marker="project"/);
  });
});
