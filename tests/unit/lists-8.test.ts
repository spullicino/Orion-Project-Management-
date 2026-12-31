import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { TICKET_VIEWS } from "@/lib/aftersales";
import {
  inMaintView,
  inMaterialView,
  inProjectView,
  inTaskView,
  isBlocked,
  MAINT_VIEWS,
  MATERIAL_VIEWS,
  pickMaintView,
  pickMaterialView,
  pickProjectView,
  PROJECT_VIEWS,
  sortMaterials,
  sortProjects,
  sortTasks,
  sortTickets,
  TASK_VIEWS,
  toCsv,
  type TaskFacts,
} from "@/lib/list-views";
import { quickTicketPatchSchema, ticketChangesSchema } from "@/lib/validation/aftersales";
import { ATTENTION_KINDS, ATTENTION_RULES } from "@/lib/work";
import type { MaintListItem, TicketRow } from "@/types/aftersales";
import type { ProjectSummary } from "@/types/board";
import type { MaterialListItem } from "@/types/materials";

// Prompt 8: saved views, sorting, filter chips and bulk actions.
const src = (f: string) => readFileSync(f, "utf8");
const TODAY = "2026-12-31";
const UUID = "00000000-0000-4000-8000-000000000001";

describe("saved views: the required tabs exist, in order", () => {
  it("Tickets New/Unassigned/Today/Overdue/Waiting/Mine/All (Open first; Today's extra links still work)", () => {
    expect(TICKET_VIEWS.filter((v) => !v.extra).map((v) => v.label)).toEqual(["Open", "New", "Unassigned", "Today", "Overdue", "Waiting", "Mine", "All"]);
    expect(TICKET_VIEWS.filter((v) => v.extra).map((v) => v.value)).toEqual(["unscheduled", "due_soon", "done"]);
  });
  it("Tasks, Materials, Projects, Maintenance", () => {
    expect(TASK_VIEWS.map((v) => v.label)).toEqual(["Mine (open)", "Overdue", "Blocked", "Due today", "No date", "All"]);
    expect(MATERIAL_VIEWS.map((v) => v.key)).toEqual(["open", "requested", "needed", "late", "ordered", "waiting", "delivered", "mine", "all"]);
    expect(PROJECT_VIEWS.map((v) => v.label)).toEqual(["Active", "At risk", "On hold", "Closed", "All"]);
    expect(MAINT_VIEWS.map((v) => v.label)).toEqual(["All", "Overdue", "Due this month", "Upcoming", "Date to confirm"]);
  });
  it("old links keep landing on the right view", () => {
    expect(pickMaterialView("new")).toBe("requested");
    expect(pickMaterialView("late")).toBe("late");
    expect(pickProjectView("attention")).toBe("risk");
    expect(pickProjectView("archived")).toBe("all");
    expect(pickMaintView("later")).toBe("upcoming");
    expect(pickMaintView(null)).toBe("all");
  });
});

describe("count rules: a tab's number is the list it opens", () => {
  it("tickets: the list and every tab number come from the same query", () => {
    const d = src("src/lib/data/aftersales.ts");
    expect(d).toContain("ticketQuery(supabase, me, { ...f, view }, lookups, nowMs, true)");
    expect(d).toContain("await ticketQuery(supabase, me, f, lookups, nowMs, false)");
    // Today = a visit today, or a response / fix due today (Malta day bounds).
    expect(d).toContain("and(visit_at.gte.${from},visit_at.lt.${to})");
    expect(src("src/app/(app)/aftersales/page.tsx")).toContain("countTicketViews(supabase, profile.id, filters, lookups, COUNTED, now)");
  });
  it("tasks", () => {
    const t = (over: Partial<TaskFacts>): TaskFacts => ({ done: false, due: null, statusName: null, priority: "medium", project: "P", title: "T", ...over });
    const rows = [t({ due: "2026-12-30" }), t({ due: TODAY }), t({}), t({ statusName: "Stuck" }), t({ done: true, due: "2026-12-01" }), t({ statusName: "Waiting" })];
    const n = (v: (typeof TASK_VIEWS)[number]["key"]) => rows.filter((r) => inTaskView(r, v, TODAY)).length;
    expect([n("mine"), n("overdue"), n("blocked"), n("today"), n("nodate"), n("all")]).toEqual([5, 1, 2, 1, 3, 6]);
    expect(isBlocked(t({ statusName: "Working on it" }))).toBe(false);
    expect(sortTasks(rows, (r) => r, "due")[0].due).toBe("2026-12-01");
  });
  it("materials", () => {
    const m = (over: Partial<MaterialListItem>) => ({ id: "x", status: "requested", needed_by: null, late: false, urgent: false, created_at: "2026-12-01T00:00:00Z", project: { id: "p", name: "P", color: "" }, requested_by: { id: "me", first_name: null, last_name: null }, deliveries: [], ...over }) as unknown as MaterialListItem;
    expect(inMaterialView(m({ needed_by: "2027-01-05" }), "needed", "me", TODAY)).toBe(true);
    expect(inMaterialView(m({ needed_by: "2027-02-05" }), "needed", "me", TODAY)).toBe(false);
    expect(inMaterialView(m({ status: "partly_delivered" }), "ordered", "me", TODAY)).toBe(true);
    expect(inMaterialView(m({ status: "delivered" }), "open", "me", TODAY)).toBe(false);
    expect(inMaterialView(m({ deliveries: [{ status: "waiting", source: "supplier" }] as MaterialListItem["deliveries"] }), "waiting", "me", TODAY)).toBe(true);
    // Urgent first, then needed-by.
    expect(sortMaterials([m({ id: "a", needed_by: "2027-01-01" }), m({ id: "b", urgent: true, needed_by: "2027-03-01" })], "needed").map((r) => r.id)).toEqual(["b", "a"]);
  });
  it("projects: At risk = amber/red health (only active projects have one); Closed = completed + archived", () => {
    const p = (status: string, level: "red" | "amber" | "green" | null) => ({ status, health: level && { level, red: 0, amber: 0, open: 0, past_end: false } }) as ProjectSummary;
    expect(inProjectView(p("active", "amber"), "risk")).toBe(true);
    expect(inProjectView(p("active", "green"), "risk")).toBe(false);
    expect(inProjectView(p("archived", null), "closed")).toBe(true);
    expect(inProjectView(p("completed", null), "active")).toBe(false);
    const named = (name: string, end: string | null) => ({ name, end_date: end, client: null }) as unknown as ProjectSummary;
    expect(sortProjects([named("b", null), named("a", "2027-01-01")], "end").map((x) => x.name)).toEqual(["a", "b"]);
  });
  it("maintenance: views count active plans; Upcoming = next 3 months and later", () => {
    const plan = (next: string | null, status = "active") => ({ status, next_due: next, due: next, remind_days: 14 }) as MaintListItem;
    expect(inMaintView(plan(null), "undated", TODAY)).toBe(true);
    expect(inMaintView(plan("2026-12-01"), "overdue", TODAY)).toBe(true);
    expect(inMaintView(plan("2027-03-01"), "upcoming", TODAY)).toBe(true);
    expect(inMaintView(plan("2027-03-01", "paused"), "all", TODAY)).toBe(false);
  });
});

describe("sorting tickets", () => {
  const t = (n: number, over: Partial<TicketRow>) => ({ id: String(n), number: n, status: "new", priority: "normal", created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z", customer: null, first_response_at: null, first_response_due: null, resolve_due: null, paused_since: null, ...over }) as TicketRow;
  it("oldest, priority, customer, due", () => {
    const rows = [t(1, { created_at: "2026-12-05T00:00:00Z", priority: "low", customer: "Zed" }), t(2, { created_at: "2026-12-02T00:00:00Z", priority: "urgent", customer: "Abel", resolve_due: "2027-01-01T00:00:00Z" })];
    expect(sortTickets(rows, "oldest", 0).map((r) => r.number)).toEqual([2, 1]);
    expect(sortTickets(rows, "priority", 0).map((r) => r.number)).toEqual([2, 1]);
    expect(sortTickets(rows, "customer", 0).map((r) => r.number)).toEqual([2, 1]);
    expect(sortTickets(rows, "due", 0)[0].number).toBe(2);
    expect(src("src/lib/data/aftersales.ts")).toContain('.order(order, { ascending: oldest })');
  });
});

describe("bulk and inline changes are safe", () => {
  it("only assignee, priority and statuses that email nobody; no resolve/close; at most 100; never empty", () => {
    expect(quickTicketPatchSchema.safeParse({ assigned_to: UUID }).success).toBe(true);
    expect(quickTicketPatchSchema.safeParse({ assigned_to: null }).success).toBe(true);
    expect(quickTicketPatchSchema.safeParse({ status: "resolved" }).success).toBe(false);
    expect(quickTicketPatchSchema.safeParse({ status: "closed" }).success).toBe(false);
    expect(quickTicketPatchSchema.safeParse({ subject: "x" }).success).toBe(false);
    expect(quickTicketPatchSchema.safeParse({}).success).toBe(false);
    expect(ticketChangesSchema.safeParse([]).success).toBe(false);
    expect(ticketChangesSchema.safeParse(Array.from({ length: 101 }, () => ({ id: UUID, patch: { priority: "high" } }))).success).toBe(false);
  });
  it("runs as the person (row security, history and audit by the database), Aftersales members only — no admin client, no delete", () => {
    const a = src("src/app/(app)/aftersales/actions.ts");
    const fn = a.slice(a.indexOf("export async function updateTickets"), a.indexOf("export async function deleteTicket"));
    expect(fn).toContain("const me = await member();");
    expect(fn).toContain("ticketChangesSchema.safeParse(changes)");
    expect(fn).toContain("const supabase = await createClient();");
    expect(fn).not.toContain("createAdminClient");
    expect(fn).not.toContain(".delete(");
  });
  it("Undo after every change; a confirmation from 10 tickets; computers only; Resolve stays on the ticket", () => {
    const b = src("src/components/aftersales/tickets-browser.tsx");
    expect(b).toContain('label: "Undo"');
    expect(b).toContain("export const CONFIRM_FROM = 10;");
    expect(b).toContain("(ids.length >= CONFIRM_FROM || closedPicked.length > 0) && !(await confirm(");
    expect(src("src/components/lists/list-controls.tsx")).toContain('"sticky bottom-4 z-30 hidden flex-wrap items-center gap-2');
    expect(b).not.toMatch(/deleteTicket/);
  });
});

describe("filters you can see; phones; shareable", () => {
  it("chips with × and a result count; Filters button with how many are on; scroll fade", () => {
    const c = src("src/components/lists/list-controls.tsx");
    expect(c).toContain("aria-label={`Remove filter: ${c.label}`}");
    expect(c).toContain("data-result-count={pending ? undefined : count}");
    expect(c).toContain("data-filters-button");
    expect(c).toContain("data-scroll-fade");
    // 8B: each change is a history step.
    expect(c).toContain("window.history.pushState(null");
    expect(c).toContain("router.push(next ? `${pathname}?${next}` : pathname, { scroll: false })");
  });
  it("every list uses them", () => {
    for (const f of ["src/components/aftersales/tickets-browser.tsx", "src/components/my-tasks/my-tasks-view.tsx", "src/components/materials/materials-view.tsx", "src/components/projects/projects-browser.tsx", "src/components/aftersales/maintenance-view.tsx"]) {
      const s = src(f);
      expect(s, f).toContain("<ViewTabs");
      expect(s, f).toContain("<ActiveFilters");
      expect(s, f).toContain("<SortSelect");
    }
    expect(src("src/components/aftersales/customers-view.tsx")).toContain("<SortSelect");
  });
  it("CSV can't run formulas and quotes properly", () => {
    expect(toCsv([["=1+1", 'a "b"', "x,y", null]])).toBe(`'=1+1,"a ""b""","x,y",`);
  });
  it("technician: Tasks due today is one tap from My Work", () => {
    expect(src("src/app/(app)/work/page.tsx")).toContain('<Link href="/my-tasks?view=today">Tasks due today</Link>');
  });
});

describe("carried from 7B", () => {
  it("Ctrl K starts empty each time it opens", () => {
    const s = src("src/components/layout/search.tsx");
    expect(s.slice(s.indexOf("const show = useCallback"), s.indexOf("const show = useCallback") + 200)).toContain('setQ("");');
  });
  it("Needs attention explains when each kind shows", () => {
    for (const k of ATTENTION_KINDS) expect(ATTENTION_RULES[k.key]).toBeTruthy();
    expect(ATTENTION_RULES["missing-update"]).toContain("16:00");
    expect(src("src/app/(app)/attention/page.tsx")).toContain("When does something show here?");
  });
  it("Inbox chips scroll with a fade", () => {
    expect(src("src/components/work/facet-chips.tsx")).toContain("<ScrollRow"); // 14C: the pills moved here
  });
  it("Tickets: the new tab shows at once and the old list is dimmed while the next loads", () => {
    const c = src("src/components/lists/list-controls.tsx");
    expect(c).toContain("useOptimistic(params.toString()");
    expect(src("src/components/aftersales/tickets-browser.tsx")).toContain('aria-busy={pending}');
  });
});
