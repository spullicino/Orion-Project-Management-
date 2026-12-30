/**
 * One place for status labels and colours (tickets, materials, leave, projects,
 * general tasks, project health and maintenance kinds).
 *
 * The older names (TICKET_STATUS in lib/aftersales, MATERIAL_STATUS in
 * types/materials, STATUS_LABEL in lib/leave, GENERAL_STATUSES in
 * types/general-tasks, HEALTH_LABEL in lib/health, MAINT_KIND in
 * lib/maintenance) are re-exported from here, so existing imports keep working.
 *
 * `tone` is Tailwind classes for a pill's background + text; `color` is a hex
 * colour (used where the UI draws dots, bars and Gantt colours).
 *
 * Deliberate duplicates that are NOT read from this file:
 * - Ticket status in SQL: app.as_status_label() (migration 0033) writes the
 *   "Status: New → In progress" history lines and the search subtitles. Keep
 *   its wording in step with TICKET_STATUS.
 * - Customer portal: lib/portal-labels.ts PORTAL_STATUS uses customer wording
 *   on purpose ("Received", "Being handled", "Waiting for you").
 * - Audit log: lib/audit.ts has its own value → label table for old/new values.
 * - General task status in SQL: migration 0026 maps not_started/working/
 *   waiting/done to the same four words for notifications.
 * - Project status: the project form (components/projects/project-form.tsx)
 *   still lists its options by hand ("Archived (hidden from the list)").
 * - Project task statuses are NOT here: each project has its own rows in
 *   public.status_labels (name + hex colour, renamable per project; new
 *   projects start with Not started / Working on it / Stuck / Done, migration
 *   0002). Kanban groups and the auto-move rules (lib/board.ts, migration
 *   0054) depend on those names.
 */
import type { HealthLevel } from "@/lib/health";
import type { LeaveStatus } from "@/lib/leave";
import type { MaintKind } from "@/lib/maintenance";
import type { ProjectStatus } from "@/types/board";
import type { TicketPriority, TicketStatus } from "@/types/database";
import type { GeneralStatus } from "@/types/general-tasks";
import type { MaterialStatus } from "@/types/materials";

export type StatusStyle = { label: string; tone: string };

// ---------------------------------------------------------------- Tickets

export const TICKET_STATUS: Record<TicketStatus, StatusStyle> = {
  new: { label: "New", tone: "bg-sky-600/15 text-sky-800 dark:text-sky-300" },
  assigned: { label: "Assigned", tone: "bg-indigo-600/15 text-indigo-800 dark:text-indigo-300" },
  in_progress: { label: "In progress", tone: "bg-amber-500/20 text-amber-900 dark:text-amber-300" },
  waiting: { label: "Waiting for customer", tone: "bg-violet-600/15 text-violet-800 dark:text-violet-300" },
  resolved: { label: "Resolved", tone: "bg-emerald-600/15 text-emerald-800 dark:text-emerald-300" },
  closed: { label: "Closed", tone: "bg-muted text-muted-foreground" },
};
export const TICKET_STATUSES = Object.keys(TICKET_STATUS) as TicketStatus[];
export const OPEN_TICKET_STATUSES: TicketStatus[] = ["new", "assigned", "in_progress", "waiting"];

export const TICKET_PRIORITY: Record<TicketPriority, StatusStyle> = {
  low: { label: "Low", tone: "bg-muted text-muted-foreground" },
  normal: { label: "Normal", tone: "bg-secondary text-secondary-foreground" },
  high: { label: "High", tone: "bg-orange-500/20 text-orange-900 dark:text-orange-300" },
  urgent: { label: "Urgent", tone: "bg-red-600 text-white" },
};
export const TICKET_PRIORITIES = Object.keys(TICKET_PRIORITY) as TicketPriority[];

// ------------------------------------------------------ Material requests

export const MATERIAL_STATUS: Record<MaterialStatus, StatusStyle> = {
  requested: { label: "Requested", tone: "bg-sky-100 text-sky-900 dark:bg-sky-900/40 dark:text-sky-100" },
  ordered: { label: "Ordered", tone: "bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-100" },
  partly_delivered: { label: "Partly delivered", tone: "bg-violet-100 text-violet-900 dark:bg-violet-900/40 dark:text-violet-100" },
  delivered: { label: "Delivered", tone: "bg-emerald-100 text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-100" },
  rejected: { label: "Rejected", tone: "bg-red-100 text-red-900 dark:bg-red-900/40 dark:text-red-100" },
  cancelled: { label: "Cancelled", tone: "bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-200" },
};
export const OPEN_MATERIAL_STATUSES: MaterialStatus[] = ["requested", "ordered", "partly_delivered"];

// ------------------------------------------------------------------ Leave

/** Leave requests have labels only (no colours yet). */
export const LEAVE_STATUS_LABEL: Record<LeaveStatus, string> = {
  pending: "Waiting for approval",
  approved: "Approved",
  partly_approved: "Partly approved",
  rejected: "Not approved",
  cancelled: "Cancelled",
};

// --------------------------------------------------------------- Projects

/**
 * Project status. The labels match what screens show today. The tones are
 * defined here for later; no screen uses them yet (the project header still
 * shows a grey badge, and nothing for Active).
 */
export const PROJECT_STATUS: Record<ProjectStatus, StatusStyle> = {
  active: { label: "Active", tone: "bg-emerald-600/15 text-emerald-800 dark:text-emerald-300" },
  on_hold: { label: "On hold", tone: "bg-amber-500/20 text-amber-900 dark:text-amber-300" },
  completed: { label: "Completed", tone: "bg-sky-600/15 text-sky-800 dark:text-sky-300" },
  archived: { label: "Archived", tone: "bg-muted text-muted-foreground" },
};
export const PROJECT_STATUSES = Object.keys(PROJECT_STATUS) as ProjectStatus[];

// ------------------------------------------- General (non-project) tasks

export const GENERAL_STATUSES: { value: GeneralStatus; label: string; color: string }[] = [
  { value: "not_started", label: "Not started", color: "#94a3b8" },
  { value: "working", label: "Working on it", color: "#f59e0b" },
  { value: "waiting", label: "Waiting", color: "#8b5cf6" },
  { value: "done", label: "Done", color: "#22c55e" },
];

// --------------------------------------------------------- Project health

export const HEALTH_LABEL: Record<HealthLevel, string> = { red: "At risk", amber: "Needs attention", green: "On track" };
/** Pill colours for HealthBadge (it adds the icon). */
export const HEALTH_TONE: Record<HealthLevel, string> = {
  green: "bg-green-500/15 text-green-800 dark:text-green-300",
  amber: "bg-amber-500/15 text-amber-800 dark:text-amber-300",
  red: "bg-red-500/15 text-red-800 dark:text-red-300",
};

// ------------------------------------------------------ Maintenance kinds

export const MAINT_KIND: Record<MaintKind, { label: string; short: string; emoji: string; tone: string }> = {
  visit: { label: "Maintenance visit", short: "Visit", emoji: "🛠️", tone: "bg-sky-600/15 text-sky-800 dark:text-sky-300" },
  equipment: { label: "Equipment service", short: "Equipment", emoji: "🧯", tone: "bg-orange-500/15 text-orange-800 dark:text-orange-300" },
  renewal: { label: "Renewal / subscription", short: "Renewal", emoji: "🔁", tone: "bg-violet-600/15 text-violet-800 dark:text-violet-300" },
};
export const MAINT_KINDS: MaintKind[] = ["visit", "equipment", "renewal"];
