/**
 * My Work, Inbox and Needs attention — the three queues (pure rules, shared by the pages, the
 * menu badges and the tests). Every row is a record that already exists (a task, ticket, visit,
 * maintenance plan, material request, approval…) and opens its existing screen.
 */
import { addDays } from "@/lib/board";

// ---------------------------------------------------------------------------
// Words: one definition of "overdue" everywhere
// ---------------------------------------------------------------------------
/**
 * Overdue = past its own due date (Malta day): a task's due date, a material request's "needed by",
 * a maintenance plan's next date, a leave request's first day — or, for a ticket, its response /
 * resolve time (the ticket's own SLA rule). Project health's red ("late") also counts tasks held up by
 * an overdue task, so it is worded "overdue or held up".
 */
export const OVERDUE = "overdue";

// ---------------------------------------------------------------------------
// My Work
// ---------------------------------------------------------------------------
export type WorkType = "task" | "general" | "ticket" | "visit" | "maintenance" | "material" | "approval" | "todo" | "daily";
export const WORK_TYPE_LABEL: Record<WorkType, string> = {
  task: "Task",
  general: "Task",
  ticket: "Ticket",
  visit: "Visit",
  maintenance: "Maintenance",
  material: "Material request",
  approval: "Approval",
  todo: "To-do",
  daily: "Daily Update",
};

export type WorkItem = {
  key: string;
  type: WorkType;
  title: string;
  /** Project, customer · site, or client. */
  context: string | null;
  /** The project's colour (a ProjectTag), when the context is a project. */
  color?: string | null;
  /** YYYY-MM-DD (Malta day) or an ISO time; null = no date. */
  due: string | null;
  /** The due is a time (a visit, a ticket's SLA) rather than a day. */
  timed?: boolean;
  /** By the record's own rule (tickets: SLA; others: due day before today). */
  overdue: boolean;
  status: string;
  /** Who it belongs to (user id) — "Mine" is owner = me. */
  owner: string | null;
  /** Everyone it's assigned to (a task or visit can have several people). */
  owners?: string[];
  ownerName: string | null;
  /** One next step, on the record's existing screen. */
  action: { label: string; href: string };
};

export type WorkScope = "mine" | "crew" | "all";
export const WORK_SCOPES: { key: WorkScope; label: string; managerOnly?: boolean }[] = [
  { key: "mine", label: "Mine" },
  { key: "crew", label: "My crew", managerOnly: true },
  { key: "all", label: "All I can see" },
];
export const pickScope = (v: string | undefined, manager: boolean): WorkScope =>
  WORK_SCOPES.find((s) => s.key === v && (!s.managerOnly || manager))?.key ?? "mine";

export type WorkGroup = "overdue" | "today" | "week" | "later" | "nodate";
export const WORK_GROUPS: { key: WorkGroup; label: string }[] = [
  { key: "overdue", label: "Overdue" },
  { key: "today", label: "Today" },
  { key: "week", label: "Next 7 days" },
  { key: "nodate", label: "No date" },
  { key: "later", label: "Later" },
];

const maltaDay = (iso: string) => (iso.length === 10 ? iso : new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Malta" }).format(new Date(iso)));

/** Which group a row goes in, by the Malta day. A row overdue by its own rule is always Overdue. */
export function workGroup(i: Pick<WorkItem, "due" | "overdue">, today: string): WorkGroup {
  if (i.overdue) return "overdue";
  if (!i.due) return "nodate";
  const day = maltaDay(i.due);
  if (day <= today) return "today"; // e.g. a paused ticket past its time: not overdue while paused
  if (day <= addDays(today, 7)) return "week";
  return "later";
}

/** Rows in their groups (soonest first inside each), only groups with rows. */
export function groupWork(items: WorkItem[], today: string) {
  const by = new Map<WorkGroup, WorkItem[]>();
  for (const i of items) {
    const g = workGroup(i, today);
    by.set(g, [...(by.get(g) ?? []), i]);
  }
  const at = (i: WorkItem) => (i.due ? (i.due.length === 10 ? `${i.due}T23:59` : i.due) : "9999");
  return WORK_GROUPS.filter((g) => by.has(g.key)).map((g) => ({ ...g, items: by.get(g.key)!.sort((a, b) => at(a).localeCompare(at(b)) || a.title.localeCompare(b.title)) }));
}

/** The My Work badge: my overdue rows. */
export const overdueCount = (items: WorkItem[], today: string) => items.filter((i) => workGroup(i, today) === "overdue").length;

/** Keep the rows of a scope: mine = owned by me; crew = owned by someone in my crew (or me). */
export function inScope(items: WorkItem[], scope: WorkScope, me: string, crew: Set<string>) {
  if (scope === "all") return items;
  const owners = (i: WorkItem) => i.owners ?? (i.owner ? [i.owner] : []);
  if (scope === "mine") return items.filter((i) => owners(i).includes(me));
  return items.filter((i) => owners(i).some((o) => o === me || crew.has(o)));
}

/** "Due 14:30", "Due Fri 2 Jan", "Due today" … for a row. */
export function dueText(i: Pick<WorkItem, "due" | "timed">, today: string, nowMs: number) {
  if (!i.due) return "No date";
  const day = maltaDay(i.due);
  const time = i.timed ? new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Europe/Malta" }).format(new Date(i.due)) : null;
  const label = day === today ? "today" : day === addDays(today, 1) ? "tomorrow" : new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`));
  if (i.timed && i.due && Date.parse(i.due) < nowMs) return `Was due ${label} ${time}`;
  return time ? `${label === "today" ? "" : `${label} `}${time}`.replace(/^./, (c) => c.toUpperCase()) : label.replace(/^./, (c) => c.toUpperCase());
}

// ---------------------------------------------------------------------------
// Age (Needs attention, Inbox)
// ---------------------------------------------------------------------------
/** A day counts from the start of that day (Malta, UTC+1 or +2: within the hour). */
const sinceMs = (iso: string) => Date.parse(iso.length === 10 ? `${iso}T00:00:00+01:00` : iso);
/** "12 min", "5 h", "3 days" — how long something has been waiting / overdue. */
export function ageText(sinceIso: string | null, nowMs: number) {
  if (!sinceIso) return "";
  const ms = Math.max(0, nowMs - sinceMs(sinceIso));
  const min = Math.floor(ms / 60000);
  if (min < 60) return `${Math.max(1, min)} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h`;
  const d = Math.floor(h / 24);
  return d === 1 ? "1 day" : `${d} days`;
}

// ---------------------------------------------------------------------------
// Needs attention
// ---------------------------------------------------------------------------
export type Severity = "critical" | "high" | "medium" | "low";
export const SEVERITY_RANK: Record<Severity, number> = { critical: 3, high: 2, medium: 1, low: 0 };
export const SEVERITY_LABEL: Record<Severity, string> = { critical: "Critical", high: "High", medium: "Medium", low: "Low" };

export type AttentionKind = "unassigned" | "overdue-ticket" | "overdue-task" | "waiting-client" | "waiting-parts" | "to-order" | "missing-punch" | "missing-update" | "sync";
export const ATTENTION_KINDS: { key: AttentionKind; label: string; one: string; severity: Severity; verb: string }[] = [
  { key: "overdue-ticket", label: "Overdue tickets", one: "Overdue ticket", severity: "critical", verb: "Overdue" },
  { key: "unassigned", label: "Unassigned tickets", one: "Unassigned ticket", severity: "high", verb: "Waiting" },
  { key: "overdue-task", label: "Overdue tasks", one: "Overdue task", severity: "high", verb: "Overdue" },
  { key: "waiting-parts", label: "Waiting for parts", one: "Waiting for parts", severity: "high", verb: "Overdue" },
  { key: "missing-punch", label: "Missing punches", one: "Missing punch out", severity: "high", verb: "Open" },
  { key: "sync", label: "Not sent from this phone", one: "Not sent", severity: "high", verb: "Waiting" },
  { key: "to-order", label: "Materials to order", one: "To order", severity: "medium", verb: "Waiting" },
  { key: "waiting-client", label: "Waiting for customer", one: "Waiting for customer", severity: "medium", verb: "Waiting" },
  { key: "missing-update", label: "Missing Daily Updates", one: "No Daily Update", severity: "low", verb: "Missing" },
];
export const attentionKind = (k: AttentionKind) => ATTENTION_KINDS.find((x) => x.key === k)!;
export const pickKind = (v: string | undefined) => ATTENTION_KINDS.find((k) => k.key === v)?.key ?? null;

export type AttentionItem = {
  key: string;
  kind: AttentionKind;
  title: string;
  context: string | null;
  /** When it started waiting / became overdue (the age is counted from here). */
  since: string | null;
  href: string;
  action: string;
  /** Raised above the kind's usual severity (e.g. an urgent material request). */
  severity?: Severity;
  owner?: string | null;
};

export const severityOf = (i: AttentionItem): Severity => i.severity ?? attentionKind(i.kind).severity;

/** Worst first, then the oldest first. */
export function sortAttention(items: AttentionItem[]) {
  const t = (i: AttentionItem) => (i.since ? sinceMs(i.since) : Infinity);
  return [...items].sort((a, b) => SEVERITY_RANK[severityOf(b)] - SEVERITY_RANK[severityOf(a)] || t(a) - t(b) || a.title.localeCompare(b.title));
}

/** Counts per kind (the filter chips — each count is the list it opens). */
export function attentionCounts(items: AttentionItem[]) {
  const out = new Map<AttentionKind, number>();
  for (const i of items) out.set(i.kind, (out.get(i.kind) ?? 0) + 1);
  return ATTENTION_KINDS.filter((k) => out.has(k.key)).map((k) => ({ ...k, count: out.get(k.key)! }));
}

// ---------------------------------------------------------------------------
// Inbox
// ---------------------------------------------------------------------------
export type InboxSection = "action" | "mentions" | "updates";
export type InboxType = "tickets" | "tasks" | "materials" | "attendance" | "people" | "daily" | "other";
export const INBOX_TYPES: { key: InboxType; label: string }[] = [
  { key: "tickets", label: "Tickets & visits" },
  { key: "tasks", label: "Tasks" },
  { key: "materials", label: "Materials" },
  { key: "attendance", label: "Leave & punches" },
  { key: "people", label: "People" },
  { key: "daily", label: "Daily updates" },
  { key: "other", label: "Other" },
];
export const pickInboxType = (v: string | undefined) => INBOX_TYPES.find((t) => t.key === v)?.key ?? null;

/** A notification's type ("ticket.sla") → the Inbox filter it belongs to. */
export function inboxTypeOf(type: string): InboxType {
  const head = type.split(".")[0];
  if (head === "ticket" || head === "booking") return "tickets";
  if (head === "task" || head === "comment" || head === "personal") return "tasks";
  if (head === "material") return "materials";
  if (head === "leave" || head === "attendance") return "attendance";
  if (head === "daily") return "daily";
  return "other";
}

/**
 * Notifications whose decision is already an Action required row (the live record): they'd be a
 * duplicate in Updates. Still on the Notifications page.
 */
export const COVERED_BY_ACTIONS = ["leave.request", "attendance.fix", "material.new"];

/** Where a notification goes in the Inbox (null: shown as an Action required row instead). */
export function inboxSectionOf(type: string): InboxSection | null {
  if (COVERED_BY_ACTIONS.includes(type)) return null;
  if (type === "mention" || type === "comment.nudge") return "mentions";
  return "updates";
}

/** A decision or a first step waiting for me — a live record, cleared only when it's done (read isn't done). */
export type InboxAction = {
  key: string;
  type: InboxType;
  title: string;
  detail: string | null;
  since: string | null;
  href: string;
  action: string;
  /** What makes it go away (shown on the row). */
  clears: string;
};
