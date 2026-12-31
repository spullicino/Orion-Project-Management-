import type { RepeatRule } from "@/types/database";
import type { BoardTask, MyTask, Priority } from "@/types/board";

/** Today's date in Malta as YYYY-MM-DD. */
export function todayISO(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Malta", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function addDays(iso: string, days: number) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export type DueState = "done" | "overdue" | "today" | "soon" | "later" | "none";

/** How urgent a due date is. "soon" = within the next 3 days. */
export function dueState(due: string | null, completed: boolean, today = todayISO()): DueState {
  if (completed) return "done";
  if (!due) return "none";
  if (due < today) return "overdue";
  if (due === today) return "today";
  if (due <= addDays(today, 3)) return "soon";
  return "later";
}

export const DUE_STYLES: Record<DueState, string> = {
  done: "text-muted-foreground",
  overdue: "text-destructive font-semibold",
  today: "text-amber-700 dark:text-amber-400 font-semibold",
  soon: "text-foreground font-medium",
  later: "text-muted-foreground",
  none: "text-muted-foreground",
};

/** "12 Mar" (adds the year only when it isn't this year). */
export function shortDate(iso: string | null, today = todayISO()) {
  if (!iso) return "";
  const d = new Date(`${iso}T12:00:00Z`);
  const sameYear = iso.slice(0, 4) === today.slice(0, 4);
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }), timeZone: "UTC" }).format(d);
}

/** Repeat options for tasks (the database creates the next one when a task is marked Done). */
export const REPEAT_OPTIONS: { value: RepeatRule; label: string }[] = [
  { value: "daily", label: "Every day" },
  { value: "weekdays", label: "Every weekday (Mon–Fri)" },
  { value: "weekly", label: "Every week" },
  { value: "fortnightly", label: "Every 2 weeks" },
  { value: "monthly", label: "Every month" },
  { value: "quarterly", label: "Every 3 months" },
  { value: "yearly", label: "Every year" },
];
export const repeatLabel = (rule: RepeatRule | null | undefined) => REPEAT_OPTIONS.find((o) => o.value === rule)?.label ?? null;

export const PRIORITIES: { value: Priority; label: string; color: string }[] = [
  // Same meanings as lib/status.ts: Critical red, High amber, Medium (the usual) and Low grey.
  { value: "critical", label: "Critical", color: "#dc2626" },
  { value: "high", label: "High", color: "#f59e0b" },
  { value: "medium", label: "Medium", color: "#94a3b8" },
  { value: "low", label: "Low", color: "#cbd5e1" },
];
export const PRIORITY_META = Object.fromEntries(PRIORITIES.map((p) => [p.value, p])) as Record<Priority, (typeof PRIORITIES)[number]>;

/** A task is blocked if any task it depends on isn't finished yet. */
export function blockingTasks<T extends Pick<BoardTask, "completed_at" | "title" | "id">>(task: Pick<BoardTask, "blocked_by">, byId: Map<string, T>): T[] {
  return task.blocked_by.map((id) => byId.get(id)).filter((t): t is NonNullable<typeof t> => !!t && !t.completed_at);
}

export type BoardFilters = {
  text: string;
  person: string | "all" | "me" | "none";
  status: string | "all" | "open";
  due: "all" | "overdue" | "week" | "none";
};

export const EMPTY_FILTERS: BoardFilters = { text: "", person: "all", status: "all", due: "all" };

export function filtersActive(f: BoardFilters) {
  return f.text.trim() !== "" || f.person !== "all" || f.status !== "all" || f.due !== "all";
}

export function filterTasks<T extends Pick<BoardTask, "title" | "assignees" | "status_id" | "due_date" | "completed_at">>(
  tasks: T[],
  f: BoardFilters,
  meId: string,
  today = todayISO(),
): T[] {
  const text = f.text.trim().toLowerCase();
  const weekEnd = addDays(today, 7);
  return tasks.filter((t) => {
    if (text && !t.title.toLowerCase().includes(text)) return false;
    if (f.person === "me" && !t.assignees.includes(meId)) return false;
    if (f.person === "none" && t.assignees.length) return false;
    if (!["all", "me", "none"].includes(f.person) && !t.assignees.includes(f.person)) return false;
    if (f.status === "open" && t.completed_at) return false;
    if (!["all", "open"].includes(f.status) && t.status_id !== f.status) return false;
    if (f.due === "overdue" && dueState(t.due_date, !!t.completed_at, today) !== "overdue") return false;
    if (f.due === "week" && (!t.due_date || t.due_date > weekEnd || t.completed_at)) return false;
    if (f.due === "none" && t.due_date) return false;
    return true;
  });
}

export type Bucket<T = MyTask> = { key: string; label: string; tasks: T[] };

/** Groups "My Tasks" into Overdue / Today / This week / Later / No date / Done recently. */
/** An open task: not ticked complete and not in a "done" column (My Tasks, My Work, Today and Ctrl K agree). */
export const isOpenTask = (t: { completed_at: string | null; status?: { is_done?: boolean } | null }) => !t.completed_at && !t.status?.is_done;

export function bucketMyTasks<T extends { completed_at: string | null; due_date: string | null } = MyTask>(tasks: T[], today = todayISO()): Bucket<T>[] {
  const weekEnd = addDays(today, 7);
  const buckets: Bucket<T>[] = [
    { key: "overdue", label: "Overdue", tasks: [] },
    { key: "today", label: "Due today", tasks: [] },
    { key: "week", label: "Next 7 days", tasks: [] },
    { key: "later", label: "Later", tasks: [] },
    { key: "none", label: "No due date", tasks: [] },
    { key: "done", label: "Done recently", tasks: [] },
  ];
  const by = Object.fromEntries(buckets.map((b) => [b.key, b]));
  for (const t of tasks) {
    if (t.completed_at || (t as { done?: boolean }).done) by.done.tasks.push(t);
    else if (!t.due_date) by.none.tasks.push(t);
    else if (t.due_date < today) by.overdue.tasks.push(t);
    else if (t.due_date === today) by.today.tasks.push(t);
    else if (t.due_date <= weekEnd) by.week.tasks.push(t);
    else by.later.tasks.push(t);
  }
  return buckets.filter((b) => b.tasks.length);
}

/** Readable text for an activity-log change. */
export function describeChange(
  field: string,
  [from, to]: [unknown, unknown],
  lookup: { status: (id: string) => string | undefined; group: (id: string) => string | undefined },
): string {
  const val = (v: unknown, kind?: "status" | "group" | "date") => {
    if (v === null || v === undefined || v === "") return "none";
    if (kind === "status") return lookup.status(String(v)) ?? "a removed status";
    if (kind === "group") return lookup.group(String(v)) ?? "another group";
    if (kind === "date") return shortDate(String(v));
    return String(v);
  };
  switch (field) {
    case "title":
      return from === null ? `created “${val(to)}”` : `renamed the task to “${val(to)}”`;
    case "status_id":
      return `changed status from ${val(from, "status")} to ${val(to, "status")}`;
    case "group_id":
      return `moved it from ${val(from, "group")} to ${val(to, "group")}`;
    case "priority":
      return `changed priority to ${val(to)}`;
    case "start_date":
      return `set the start date to ${val(to, "date")}`;
    case "due_date":
      return `set the due date to ${val(to, "date")}`;
    case "progress":
      return `updated progress to ${val(to)}%`;
    case "description":
      return "edited the description";
    case "custom_values":
      return "updated a column";
    default:
      return `changed ${field.replace(/_/g, " ")}`;
  }
}

/** Suggested dates: below = starts the day after the task finishes; above = ends the day before it starts. */
export function suggestDates(anchor: Pick<BoardTask, "start_date" | "due_date">, where: "above" | "below") {
  const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
  const length = anchor.start_date && anchor.due_date ? Math.max(0, days(anchor.start_date, anchor.due_date)) : 4;
  if (where === "below") {
    const from = anchor.due_date ?? anchor.start_date;
    if (!from) return { start: "", due: "" };
    const start = addDays(from, 1);
    return { start, due: addDays(start, length) };
  }
  const to = anchor.start_date ?? anchor.due_date;
  if (!to) return { start: "", due: "" };
  const due = addDays(to, -1);
  return { start: addDays(due, -length), due };
}

// ---------------------------------------------------------------------------
// Moving a task to the group that matches its status (same rules as the database, update 0054).
// ---------------------------------------------------------------------------

/** "✅ In-Progress " → "in progress" */
export const groupKey = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const STAGE_GROUPS = {
  done: ["done", "completed", "complete", "finished"],
  progress: ["in progress", "working on it", "working", "ongoing", "wip"],
  todo: ["to do", "todo", "not started", "backlog"],
} as const;

/** Which kind of group a status belongs in, or null when the task should stay where it is (e.g. Stuck). */
export function statusStage(label: { name: string; is_done: boolean } | null | undefined): keyof typeof STAGE_GROUPS | null {
  if (!label) return null;
  if (label.is_done) return "done";
  const key = groupKey(label.name);
  if ((STAGE_GROUPS.progress as readonly string[]).includes(key)) return "progress";
  if ((STAGE_GROUPS.todo as readonly string[]).includes(key)) return "todo";
  return null;
}

/** Is this a status group ("To do", "In progress", "Done"…) that tasks move in and out of? */
export const isStatusGroup = (name: string) => Object.values(STAGE_GROUPS).some((names) => (names as readonly string[]).includes(groupKey(name)));

/** The project's group for that status (the first one by position), or null. */
export function autoGroupFor<G extends { id: string; name: string; position: number }>(label: { name: string; is_done: boolean } | null | undefined, groups: G[]): G | null {
  const stage = statusStage(label);
  if (!stage) return null;
  const names: readonly string[] = STAGE_GROUPS[stage];
  return [...groups].sort((a, b) => a.position - b.position).find((g) => names.includes(groupKey(g.name))) ?? null;
}

// Words that read like a task status (so a Board group with that name could be mistaken for one).
const STATUS_WORDS = ["not started", "to do", "todo", "working on it", "in progress", "stuck", "blocked", "waiting", "on hold", "review", "done", "completed", "finished"];
const norm = (s: string) => s.trim().toLowerCase();

/**
 * A Kanban card's group tag. The card's column IS its status, so the group
 * name is hidden when it's the same word as the column, and shown as
 * "Group: …" when it looks like a status (e.g. group "Done" in the
 * "Working on it" column) — never as a second, conflicting status.
 */
export function kanbanGroupTag(group: string, column: string | null, statusNames: string[]): { show: boolean; text: string } {
  const g = norm(group);
  if (column && g === norm(column)) return { show: false, text: "" };
  const looksLikeStatus = statusNames.some((n) => norm(n) === g) || STATUS_WORDS.includes(g);
  return { show: true, text: looksLikeStatus ? `Group: ${group}` : group };
}

/**
 * Colour of "Waiting (n)" (a task waiting for other tasks): amber while it
 * waits, red only when a task it waits for is itself overdue — the same rule
 * as project health. Grey when nothing is left to wait for.
 */
export function waitingTone(open: { due_date: string | null }[], today = todayISO()): "late" | "waiting" | "clear" {
  if (!open.length) return "clear";
  return open.some((t) => !!t.due_date && t.due_date < today) ? "late" : "waiting";
}
export const WAITING_CLASS = { late: "font-medium text-destructive", waiting: "font-medium text-amber-700 dark:text-amber-300", clear: "text-muted-foreground" } as const;
