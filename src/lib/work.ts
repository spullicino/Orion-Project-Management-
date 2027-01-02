/**
 * My Work, Inbox and Needs attention — the three queues (pure rules, shared by the pages, the
 * menu badges and the tests). Every row is a record that already exists (a task, ticket, visit,
 * maintenance plan, material request, approval…) and opens its existing screen.
 */
import { CATEGORIES, categoryOf, MENTION_TYPES, pickCategory, type Category } from "@/lib/notify-model";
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
export type WorkType = "task" | "general" | "ticket" | "visit" | "maintenance" | "material" | "approval" | "todo" | "daily" | "follow_up" | "opportunity" | "tender" | "quote";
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
  follow_up: "Follow-up",
  opportunity: "Opportunity",
  tender: "Tender",
  quote: "Quote",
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
  /** A visit: the ticket / plan row it belongs to ("ticket:<id>"), so the two show as one. */
  about?: string;
  /** A ticket / plan with a visit booked: when (shown on its row). */
  visitAt?: string;
};

/**
 * A booked visit for a ticket or plan that is also in the list shows once: on the ticket / plan row
 * ("Visit: tomorrow 10:00"). The row is grouped by the sooner of its own due time and the visit,
 * unless it's already overdue by its own rule.
 */
export function mergeVisits(items: WorkItem[]): WorkItem[] {
  const byKey = new Map(items.map((i) => [i.key, i]));
  const out: WorkItem[] = [];
  for (const i of items) {
    const target = i.type === "visit" && i.about ? byKey.get(i.about) : undefined;
    if (!target) {
      out.push(i);
      continue;
    }
    if (!target.visitAt || i.due! < target.visitAt) target.visitAt = i.due!;
    if (!target.overdue && (!target.due || Date.parse(i.due!) < Date.parse(target.due.length === 10 ? `${target.due}T23:59:00Z` : target.due))) {
      target.due = i.due;
      target.timed = true;
    }
  }
  return out;
}

export type WorkScope = "mine" | "crew" | "all";
export const WORK_SCOPES: { key: WorkScope; label: string; managerOnly?: boolean }[] = [
  { key: "mine", label: "Mine" },
  { key: "crew", label: "My crew", managerOnly: true },
  { key: "all", label: "All I can see" },
];
/** What each scope shows, said on the page (so a short list is never mistaken for "everything"). */
export const SCOPE_TEXT: Record<WorkScope, string> = {
  mine: "Everything assigned to you or waiting for you — tasks, tickets, visits, maintenance, your material requests, approvals and to-dos.",
  crew: "Open work assigned to you or to the people on your projects and in the modules you manage. Work nobody has yet is under All I can see.",
  all: "Every open piece of work you're allowed to see — including tickets, tasks and visits nobody has been given yet.",
};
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
const sinceMs = (iso: string) => (iso.length === 10 ? maltaTimeMs(iso, 0) : Date.parse(iso));

/** Malta's UTC offset (minutes) at a moment: +60 in winter, +120 in summer. */
export function maltaOffsetMin(ms: number) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Malta", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(new Date(ms))
      .map((x) => [x.type, x.value]),
  );
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
  return Math.round((asUtc - Math.floor(ms / 60000) * 60000) / 60000);
}
/** A Malta wall-clock time on a Malta day, as a moment (e.g. 16:00 on 2026-12-31 = 15:00 UTC). */
export function maltaTimeMs(day: string, hour: number) {
  const guess = Date.parse(`${day}T${String(hour).padStart(2, "0")}:00:00Z`);
  return guess - maltaOffsetMin(guess) * 60000;
}

/**
 * When a missing Daily Update starts to count: 16:00 Malta time on a working day (Monday–Saturday).
 * Before that it isn't missing yet — the day isn't over — so nothing is flagged overnight or in the morning.
 */
export const DAILY_UPDATE_DUE_HOUR = 16;
export function dailyUpdateDueAt(today: string, nowMs: number): string | null {
  if (new Date(`${today}T12:00:00Z`).getUTCDay() === 0) return null; // Sunday
  const due = maltaTimeMs(today, DAILY_UPDATE_DUE_HOUR);
  return nowMs >= due ? new Date(due).toISOString() : null;
}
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

export type AttentionKind = "unassigned" | "overdue-ticket" | "overdue-task" | "waiting-client" | "waiting-parts" | "to-order" | "missing-punch" | "missing-update" | "sync" | "overdue-follow-up" | "stale-opportunity" | "tender-deadline" | "tender-cancelled";
export const ATTENTION_KINDS: { key: AttentionKind; label: string; one: string; severity: Severity; verb: string }[] = [
  { key: "overdue-ticket", label: "Overdue tickets", one: "Overdue ticket", severity: "high", verb: "Overdue" },
  { key: "unassigned", label: "Unassigned tickets", one: "Unassigned ticket", severity: "high", verb: "Waiting" },
  { key: "overdue-task", label: "Overdue tasks", one: "Overdue task", severity: "high", verb: "Overdue" },
  { key: "waiting-parts", label: "Waiting for parts", one: "Waiting for parts", severity: "high", verb: "Overdue" },
  { key: "missing-punch", label: "Missing punches", one: "Missing punch out", severity: "high", verb: "Open" },
  { key: "sync", label: "Not sent from this phone", one: "Not sent", severity: "high", verb: "Waiting" },
  { key: "to-order", label: "Materials to order", one: "To order", severity: "medium", verb: "Waiting" },
  { key: "overdue-follow-up", label: "Overdue follow-ups", one: "Overdue follow-up", severity: "medium", verb: "Overdue" },
  { key: "stale-opportunity", label: "Opportunities to chase", one: "Opportunity to chase", severity: "medium", verb: "Late" },
  { key: "tender-deadline", label: "Tender deadlines", one: "Tender deadline", severity: "high", verb: "Due" },
  { key: "tender-cancelled", label: "Cancelled tenders", one: "Cancelled tender", severity: "high", verb: "Cancelled" },
  { key: "waiting-client", label: "Waiting for customer", one: "Waiting for customer", severity: "medium", verb: "Waiting" },
  { key: "missing-update", label: "Missing Daily Updates", one: "No Daily Update", severity: "low", verb: "Missing" },
];
/** When each kind shows up on Needs attention (said on the page, so nobody has to guess the thresholds). */
export const ATTENTION_RULES: Record<AttentionKind, string> = {
  "overdue-ticket": "past its response or fix target (paused tickets don't count). High; Critical only when it's Urgent or more than 3 days overdue",
  unassigned: "open with nobody on it — from the moment it's created",
  "overdue-task": "past its due day and not done (Malta time)",
  "waiting-parts": "past the needed-by date and not delivered",
  "missing-punch": "punched in 16 hours ago or more, with no punch out",
  sync: "saved on this phone but not sent yet",
  "to-order": "a material request nobody has ordered yet (managers)",
  "waiting-client": "waiting for the customer to reply",
  "missing-update": "no Daily Update by 16:00, Monday to Saturday",
  "overdue-follow-up": "a client follow-up past its time and not done (CRM). High when 3 days late or more",
  "stale-opportunity": "an open opportunity whose next action is past its time, or whose expected close date has passed (CRM). High when 3 days late or more",
  "tender-deadline": "an accepted tender due within 3 days with tasks still open (High), or a tender still waiting for Accept / Reject a week before its deadline (Medium). Tenders you can see only",
  "tender-cancelled": "a tender you're deciding on or bidding for that the authority cancelled",
};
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
  /** Rows that belong together (overdue tasks of one project): shown under one heading when there are 2+. */
  group?: { key: string; label: string; href: string };
};

/** Overdue tickets are High; Critical is kept for the ones that really are (Prompt 16B). */
export const CRITICAL_OVERDUE_HOURS = 72;
export function overdueTicketSeverity(priority: string | null | undefined, since: string | null, nowMs: number): Severity {
  if (priority === "urgent") return "critical";
  if (since && nowMs - Date.parse(since) > CRITICAL_OVERDUE_HOURS * 3_600_000) return "critical";
  return "high";
}

export type AttentionBlock = { type: "row"; item: AttentionItem } | { type: "group"; key: string; label: string; href: string; items: AttentionItem[] };
/**
 * The list as shown: rows that share a group (2+ overdue tasks in one project) come together under one
 * heading, placed where the group's first (worst, oldest) row would be. Order is otherwise unchanged.
 */
export function groupAttention(items: AttentionItem[]): AttentionBlock[] {
  const sizes = new Map<string, number>();
  for (const i of items) if (i.group) sizes.set(i.group.key, (sizes.get(i.group.key) ?? 0) + 1);
  const out: AttentionBlock[] = [];
  const open = new Map<string, Extract<AttentionBlock, { type: "group" }>>();
  for (const i of items) {
    const g = i.group;
    if (!g || (sizes.get(g.key) ?? 0) < 2) {
      out.push({ type: "row", item: i });
      continue;
    }
    let block = open.get(g.key);
    if (!block) {
      block = { type: "group", key: g.key, label: g.label, href: g.href, items: [] };
      open.set(g.key, block);
      out.push(block);
    }
    block.items.push(i);
  }
  return out;
}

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
/** The Type filter: the shared categories (notify-model) — the same words on Notifications and Profile. */
export type InboxType = Category;
export const INBOX_TYPES = CATEGORIES;
export const pickInboxType = (v: string | undefined) => pickCategory(v);

/** The Inbox's section filter (?show=): one section, or all three. */
export const INBOX_SECTIONS: { key: InboxSection; label: string }[] = [
  { key: "action", label: "Action required" },
  { key: "mentions", label: "Mentions" },
  { key: "updates", label: "Updates" },
];
export const pickInboxSection = (v: string | undefined) => INBOX_SECTIONS.find((t) => t.key === v)?.key ?? null;

/** A notification's type ("ticket.sla") → the Type filter it belongs to (a mention: where it was written). */
export const inboxTypeOf = (type: string, link?: string | null): InboxType => categoryOf(type, link);

/**
 * Notifications whose decision is already an Action required row (the live record): they'd be a
 * duplicate in Updates. Still on the Notifications page.
 */
export const COVERED_BY_ACTIONS = ["leave.request", "attendance.fix", "material.new"];

/** Where a notification goes in the Inbox (null: shown as an Action required row instead). */
export function inboxSectionOf(type: string): InboxSection | null {
  if (COVERED_BY_ACTIONS.includes(type)) return null;
  if (MENTION_TYPES.includes(type)) return "mentions";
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
