/**
 * Saved views, sorting and filter chips for the big lists (Prompt 8): the rules in one place, so the
 * number on a view tab is always the length of the list it opens.
 *
 * Tickets are filtered by the database (the page counts each view with the same query); the other
 * lists are already loaded whole and are filtered here.
 */
import type { MaintListItem, TicketRow } from "@/types/aftersales";
import type { MaterialListItem } from "@/types/materials";
import type { ProjectSummary } from "@/types/board";
import { slaInfo } from "@/lib/aftersales";
import { addDays } from "@/lib/board";
import { planGroup } from "@/lib/maintenance";
import { OPEN_MATERIAL_STATUSES } from "@/lib/status";

export type Option<K extends string = string> = { key: K; label: string };
export const pick = <K extends string>(list: readonly Option<K>[], v: string | null | undefined, fallback: K): K => list.find((o) => o.key === v)?.key ?? fallback;

/** "1 ticket" / "12 tickets". */
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const byText = (a: string | null | undefined, b: string | null | undefined) => (a ?? "\uffff").localeCompare(b ?? "\uffff", "en", { sensitivity: "base" });
const byDate = (a: string | null | undefined, b: string | null | undefined) => (a ?? "9999").localeCompare(b ?? "9999");

// ------------------------------------------------------------------ Tickets

export type TicketSort = "updated" | "due" | "oldest" | "newest" | "priority" | "status" | "customer";
export const TICKET_SORTS: Option<TicketSort>[] = [
  { key: "updated", label: "Recently updated" },
  { key: "due", label: "Due soonest" },
  { key: "oldest", label: "Oldest first" },
  { key: "newest", label: "Newest first" },
  { key: "priority", label: "Priority" },
  { key: "status", label: "Status" },
  { key: "customer", label: "Client A–Z" },
];
const PRIORITY_RANK: Record<string, number> = { urgent: 0, high: 1, normal: 2, low: 3, critical: 0, medium: 2 };
const TICKET_STATUS_RANK: Record<string, number> = { new: 0, assigned: 1, in_progress: 2, waiting: 3, resolved: 4, closed: 5 };

/** Oldest / newest are also asked of the database (so the right 300 are loaded); this orders the rest. */
export function sortTickets(rows: TicketRow[], sort: TicketSort, nowMs: number): TicketRow[] {
  const out = [...rows];
  const tie = (a: TicketRow, b: TicketRow) => b.updated_at.localeCompare(a.updated_at);
  if (sort === "oldest") return out.sort((a, b) => a.created_at.localeCompare(b.created_at));
  if (sort === "newest") return out.sort((a, b) => b.created_at.localeCompare(a.created_at));
  if (sort === "due") return out.sort((a, b) => byDate(slaInfo(a, nowMs)?.due, slaInfo(b, nowMs)?.due) || tie(a, b));
  if (sort === "priority") return out.sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || tie(a, b));
  if (sort === "status") return out.sort((a, b) => TICKET_STATUS_RANK[a.status] - TICKET_STATUS_RANK[b.status] || tie(a, b));
  if (sort === "customer") return out.sort((a, b) => byText(a.customer, b.customer) || tie(a, b));
  return out.sort(tie);
}

/** Bulk / inline status changes: only the ones that send nothing to the customer. Resolve and close stay on the ticket (closing email). */
export const QUICK_TICKET_STATUSES = ["new", "assigned", "in_progress", "waiting"] as const;

// ------------------------------------------------------------------ My Tasks

export type TaskView = "mine" | "overdue" | "blocked" | "today" | "nodate" | "all";
export const TASK_VIEWS: Option<TaskView>[] = [
  { key: "mine", label: "Mine (open)" },
  { key: "overdue", label: "Overdue" },
  { key: "blocked", label: "Blocked" },
  { key: "today", label: "Due today" },
  { key: "nodate", label: "No date" },
  { key: "all", label: "All" },
];
/** My Tasks → Tasks I gave (?given=). */
export const GAVE_VIEWS: Option<"open" | "done" | "all">[] = [
  { key: "open", label: "Still open" },
  { key: "done", label: "Done (30 days)" },
  { key: "all", label: "All" },
];
export type TaskSort = "due" | "priority" | "project" | "name";
export const TASK_SORTS: Option<TaskSort>[] = [
  { key: "due", label: "Due date" },
  { key: "priority", label: "Priority" },
  { key: "project", label: "Project" },
  { key: "name", label: "Name A–Z" },
];
/** What the task views need to know about a project task or a general task. */
export type TaskFacts = { done: boolean; due: string | null; statusName: string | null; priority: string | null; project: string | null; title: string };
/** Blocked: a "Stuck" / "Blocked" status on a project task, or "Waiting" on a general task. */
export const isBlocked = (t: TaskFacts) => !t.done && /stuck|blocked|waiting|on hold/i.test(t.statusName ?? "");
export function inTaskView(t: TaskFacts, view: TaskView, today: string): boolean {
  if (view === "all") return true;
  if (t.done) return false;
  if (view === "overdue") return !!t.due && t.due < today;
  if (view === "today") return t.due === today;
  if (view === "nodate") return !t.due;
  if (view === "blocked") return isBlocked(t);
  return true;
}
export function sortTasks<T>(rows: T[], facts: (t: T) => TaskFacts, sort: TaskSort): T[] {
  const out = [...rows];
  const due = (a: T, b: T) => byDate(facts(a).due, facts(b).due);
  if (sort === "priority") return out.sort((a, b) => (PRIORITY_RANK[facts(a).priority ?? "normal"] ?? 2) - (PRIORITY_RANK[facts(b).priority ?? "normal"] ?? 2) || due(a, b));
  if (sort === "project") return out.sort((a, b) => byText(facts(a).project, facts(b).project) || due(a, b));
  if (sort === "name") return out.sort((a, b) => byText(facts(a).title, facts(b).title));
  return out.sort(due);
}

// ------------------------------------------------------------------ Materials

export type MaterialView = "open" | "requested" | "needed" | "late" | "ordered" | "waiting" | "delivered" | "mine" | "all" | "pick";
export const MATERIAL_VIEWS: Option<MaterialView>[] = [
  { key: "open", label: "Open" },
  { key: "requested", label: "Requested" },
  { key: "needed", label: "Needed this week" },
  { key: "late", label: "Overdue" },
  { key: "ordered", label: "Ordered" },
  { key: "waiting", label: "Waiting" },
  { key: "delivered", label: "Delivered" },
  { key: "mine", label: "Mine" },
  { key: "all", label: "All" },
];
/** Old links (?show=new from Today) still open the right list. */
export const pickMaterialView = (v: string | null | undefined): MaterialView => (v === "new" ? "requested" : v === "pick" ? "pick" : pick(MATERIAL_VIEWS, v, "open"));
const isOpenMaterial = (r: MaterialListItem) => OPEN_MATERIAL_STATUSES.includes(r.status);
export function inMaterialView(r: MaterialListItem, view: MaterialView, meId: string, today: string): boolean {
  switch (view) {
    case "open":
      return isOpenMaterial(r);
    case "requested":
      return r.status === "requested";
    case "needed":
      // Still open and needed within the next 7 days (or already past it).
      return isOpenMaterial(r) && !!r.needed_by && r.needed_by <= addDays(today, 7);
    case "late":
      return isOpenMaterial(r) && !!r.late;
    case "ordered":
      return r.status === "ordered" || r.status === "partly_delivered";
    case "waiting":
      // Open, with a delivery that hasn't started (not ordered / picked yet).
      return isOpenMaterial(r) && (r.deliveries ?? []).some((d) => d.status === "waiting");
    case "pick":
      return isOpenMaterial(r) && (r.deliveries ?? []).some((d) => d.source === "stores" && d.status === "waiting");
    case "delivered":
      return r.status === "delivered";
    case "mine":
      return r.requested_by?.id === meId;
    default:
      return true;
  }
}
export type MaterialSort = "needed" | "newest" | "oldest" | "project" | "status";
export const MATERIAL_SORTS: Option<MaterialSort>[] = [
  { key: "needed", label: "Needed by" },
  { key: "newest", label: "Newest first" },
  { key: "oldest", label: "Oldest first" },
  { key: "project", label: "Project" },
  { key: "status", label: "Status" },
];
const MATERIAL_STATUS_RANK: Record<string, number> = { requested: 0, ordered: 1, partly_delivered: 2, delivered: 3, rejected: 4, cancelled: 5 };
export function sortMaterials(rows: MaterialListItem[], sort: MaterialSort): MaterialListItem[] {
  const out = [...rows];
  const newest = (a: MaterialListItem, b: MaterialListItem) => b.created_at.localeCompare(a.created_at);
  if (sort === "newest") return out.sort(newest);
  if (sort === "oldest") return out.sort((a, b) => a.created_at.localeCompare(b.created_at));
  if (sort === "project") return out.sort((a, b) => byText(a.project.name, b.project.name) || newest(a, b));
  if (sort === "status") return out.sort((a, b) => MATERIAL_STATUS_RANK[a.status] - MATERIAL_STATUS_RANK[b.status] || newest(a, b));
  return out.sort((a, b) => Number(!!b.urgent) - Number(!!a.urgent) || byDate(a.needed_by, b.needed_by) || newest(a, b));
}

// ------------------------------------------------------------------ Projects

export type ProjectView = "active" | "risk" | "hold" | "closed" | "all";
export const PROJECT_VIEWS: Option<ProjectView>[] = [
  { key: "active", label: "Active" },
  { key: "risk", label: "At risk" },
  { key: "hold", label: "On hold" },
  { key: "closed", label: "Closed" },
  { key: "all", label: "All" },
];
/** Today's "projects need attention" link (?view=attention) opens At risk; the old "archived" opens All. */
export const pickProjectView = (v: string | null | undefined): ProjectView => (v === "attention" ? "risk" : v === "archived" ? "all" : pick(PROJECT_VIEWS, v, "active"));
type ProjectFacts = Pick<ProjectSummary, "status" | "health">;
/** At risk = amber or red health on a project still running (the same rule as Today's "need attention"). */
export function inProjectView(p: ProjectFacts, view: ProjectView): boolean {
  if (view === "active") return p.status === "active";
  if (view === "risk") return (p.status === "active" || p.status === "on_hold") && !!p.health && p.health.level !== "green";
  if (view === "hold") return p.status === "on_hold";
  if (view === "closed") return p.status === "completed" || p.status === "archived";
  return true;
}
export type ProjectSort = "name" | "client" | "end" | "risk" | "progress" | "newest";
export const PROJECT_SORTS: Option<ProjectSort>[] = [
  { key: "name", label: "Name A–Z" },
  { key: "client", label: "Client A–Z" },
  { key: "end", label: "End date" },
  { key: "risk", label: "Most at risk" },
  { key: "progress", label: "Least done first" },
  { key: "newest", label: "Newest first" },
];
const HEALTH_RANK = { red: 0, amber: 1, green: 2 } as const;
const pctDone = (p: ProjectSummary) => (p.task_count ? p.done_count / p.task_count : 0);
export function sortProjects(rows: ProjectSummary[], sort: ProjectSort): ProjectSummary[] {
  const out = [...rows];
  const name = (a: ProjectSummary, b: ProjectSummary) => byText(a.name, b.name);
  if (sort === "client") return out.sort((a, b) => byText(a.client?.name, b.client?.name) || name(a, b));
  if (sort === "end") return out.sort((a, b) => byDate(a.end_date, b.end_date) || name(a, b));
  if (sort === "risk") return out.sort((a, b) => HEALTH_RANK[a.health?.level ?? "green"] - HEALTH_RANK[b.health?.level ?? "green"] || (b.health?.red ?? 0) - (a.health?.red ?? 0) || b.overdue_count - a.overdue_count || name(a, b));
  if (sort === "progress") return out.sort((a, b) => pctDone(a) - pctDone(b) || name(a, b));
  if (sort === "newest") return out.sort((a, b) => b.created_at.localeCompare(a.created_at));
  return out.sort(name);
}

// ------------------------------------------------------------------ Maintenance

export type MaintView = "all" | "overdue" | "month" | "upcoming" | "undated";
export const MAINT_VIEWS: Option<MaintView>[] = [
  { key: "all", label: "All" },
  { key: "overdue", label: "Overdue" },
  { key: "month", label: "Due this month" },
  { key: "upcoming", label: "Upcoming" },
  { key: "undated", label: "Date to confirm" },
];
/** ?show= from Today: undated / overdue / month; soon and later both open Upcoming. */
export const pickMaintView = (v: string | null | undefined): MaintView => (v === "soon" || v === "later" ? "upcoming" : pick(MAINT_VIEWS, v, "all"));
/** Views count active plans only (paused and ended ones are listed apart, as before). */
export function inMaintView(p: MaintListItem, view: MaintView, today: string): boolean {
  if (p.status !== "active") return false;
  if (view === "all") return true;
  const g = planGroup(p, today);
  return view === "upcoming" ? g === "soon" || g === "later" : g === view;
}
export type MaintSort = "due" | "customer" | "title" | "frequency";
export const MAINT_SORTS: Option<MaintSort>[] = [
  { key: "due", label: "Due date" },
  { key: "customer", label: "Client A–Z" },
  { key: "title", label: "Plan A–Z" },
  { key: "frequency", label: "Most frequent" },
];
/** How often a plan repeats, in months (null = once only). */
export function everyMonths(p: Pick<MaintListItem, "every_unit" | "every_count">): number | null {
  if (!p.every_unit || !p.every_count) return null;
  return p.every_unit === "weeks" ? (p.every_count * 7) / 30.4 : p.every_unit === "years" ? p.every_count * 12 : p.every_count;
}
/** The sort names with their direction: "Client Z–A", "Due date · latest first" once a column is reversed. */
export function maintSortOptions(dir: "asc" | "desc"): Option<MaintSort>[] {
  if (dir === "asc") return MAINT_SORTS;
  const desc: Record<MaintSort, string> = { due: "Due date · latest first", customer: "Client Z–A", title: "Plan Z–A", frequency: "Least frequent" };
  return MAINT_SORTS.map((o) => ({ ...o, label: desc[o.key] }));
}
export function sortMaint(rows: MaintListItem[], sort: MaintSort): MaintListItem[] {
  const out = [...rows];
  if (sort === "customer") return out.sort((a, b) => byText(a.customer.name, b.customer.name) || byText(a.title, b.title));
  if (sort === "title") return out.sort((a, b) => byText(a.title, b.title));
  if (sort === "frequency") return out.sort((a, b) => (everyMonths(a) ?? Infinity) - (everyMonths(b) ?? Infinity) || byText(a.title, b.title));
  return out.sort((a, b) => byDate(a.next_due ? a.due : null, b.next_due ? b.due : null));
}

// ------------------------------------------------------------------ CSV

/** A spreadsheet-safe CSV (quotes; a leading = + - @ can't run as a formula). */
export function toCsv(rows: (string | number | null | undefined)[][]): string {
  const cell = (v: string | number | null | undefined) => {
    let s = v == null ? "" : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return rows.map((r) => r.map(cell).join(",")).join("\r\n");
}
