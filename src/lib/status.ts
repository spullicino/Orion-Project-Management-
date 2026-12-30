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
 * Colour meanings (`kind`, see TONE): grey = not started / new / closed,
 * blue = moving (assigned, in progress, ordered, active), amber = waiting or
 * needs attention, green = done, red = a real exception only (overdue, SLA
 * breached, late). "alert" is a softer red for flags that need action but
 * aren't late yet (Urgent, At risk), so a true exception still stands out.
 * Words always come with the colour.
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
import type { TicketPriority, TicketStatus } from "@/types/database";
import type { GeneralStatus } from "@/types/general-tasks";
import type { DeliveryStatus, MaterialStatus } from "@/types/materials";
import type { ProjectStatus, VariationApproval } from "@/types/board";

/** What a colour means. */
export type ToneKind = "neutral" | "info" | "warning" | "success" | "alert" | "danger";
export const TONE: Record<ToneKind, string> = {
  neutral: "bg-slate-500/15 text-slate-700 dark:text-slate-300",
  info: "bg-blue-600/15 text-blue-800 dark:text-blue-300",
  warning: "bg-amber-500/20 text-amber-900 dark:text-amber-300",
  success: "bg-emerald-600/15 text-emerald-800 dark:text-emerald-300",
  alert: "bg-red-500/15 text-red-800 dark:text-red-300",
  danger: "bg-red-600 text-white",
};
/** Hex versions, for dots and bars. */
export const TONE_HEX: Record<ToneKind, string> = { neutral: "#94a3b8", info: "#3b82f6", warning: "#f59e0b", success: "#22c55e", alert: "#f87171", danger: "#dc2626" };

export type StatusStyle = { label: string; tone: string; kind?: ToneKind };
const st = (label: string, kind: ToneKind): StatusStyle => ({ label, tone: TONE[kind], kind });

// ---------------------------------------------------------------- Tickets

export const TICKET_STATUS: Record<TicketStatus, StatusStyle> = {
  new: st("New", "neutral"),
  assigned: st("Assigned", "info"),
  in_progress: st("In progress", "info"),
  waiting: st("Waiting for customer", "warning"),
  resolved: st("Resolved", "success"),
  closed: st("Closed", "neutral"),
};
export const TICKET_STATUSES = Object.keys(TICKET_STATUS) as TicketStatus[];
export const OPEN_TICKET_STATUSES: TicketStatus[] = ["new", "assigned", "in_progress", "waiting"];

export const TICKET_PRIORITY: Record<TicketPriority, StatusStyle> = {
  low: st("Low", "neutral"),
  normal: st("Normal", "neutral"),
  high: st("High", "warning"),
  urgent: st("Urgent", "alert"),
};
export const TICKET_PRIORITIES = Object.keys(TICKET_PRIORITY) as TicketPriority[];

// ------------------------------------------------------ Material requests

export const MATERIAL_STATUS: Record<MaterialStatus, StatusStyle> = {
  requested: st("Requested", "neutral"),
  ordered: st("Ordered", "info"),
  partly_delivered: st("Partly delivered", "info"),
  delivered: st("Delivered", "success"),
  rejected: st("Rejected", "warning"),
  cancelled: st("Cancelled", "neutral"),
};
export const OPEN_MATERIAL_STATUSES: MaterialStatus[] = ["requested", "ordered", "partly_delivered"];

// ------------------------------------------------------------------ Leave

export const LEAVE_STATUS: Record<LeaveStatus, StatusStyle> = {
  pending: st("Waiting for approval", "warning"),
  approved: st("Approved", "success"),
  partly_approved: st("Partly approved", "success"),
  rejected: st("Not approved", "neutral"),
  cancelled: st("Cancelled", "neutral"),
};
export const LEAVE_STATUS_LABEL = Object.fromEntries(Object.entries(LEAVE_STATUS).map(([k, v]) => [k, v.label])) as Record<LeaveStatus, string>;

// --------------------------------------------------------------- Projects

/** Project status. Screens show it for On hold, Completed and Archived (Active is the normal case). */
export const PROJECT_STATUS: Record<ProjectStatus, StatusStyle> = {
  active: st("Active", "info"),
  on_hold: st("On hold", "warning"),
  completed: st("Completed", "success"),
  archived: st("Archived", "neutral"),
};
export const PROJECT_STATUSES = Object.keys(PROJECT_STATUS) as ProjectStatus[];

// ------------------------------------------- General (non-project) tasks

export const GENERAL_STATUSES: { value: GeneralStatus; label: string; color: string }[] = [
  { value: "not_started", label: "Not started", color: TONE_HEX.neutral },
  { value: "working", label: "Working on it", color: TONE_HEX.info },
  { value: "waiting", label: "Waiting", color: TONE_HEX.warning },
  { value: "done", label: "Done", color: TONE_HEX.success },
];

// --------------------------------------------------------- Project health

export const HEALTH_LABEL: Record<HealthLevel, string> = { red: "At risk", amber: "Needs attention", green: "On track" };
/** Health: On track green; Needs attention (behind schedule, one late task) amber; At risk — only when it's serious (important tasks late, many late, or past the end date) — soft red. */
export const HEALTH_KIND: Record<HealthLevel, ToneKind> = { green: "success", amber: "warning", red: "alert" };
export const HEALTH_TONE: Record<HealthLevel, string> = { green: TONE.success, amber: TONE.warning, red: TONE.alert };
/** A task's own risk mark (the icon next to it): red when late, amber when it needs attention. */
export const RISK_LABEL = { red: "Late", amber: "Needs attention" } as const;

// ------------------------------------------------------ Maintenance kinds

export const MAINT_KIND: Record<MaintKind, { label: string; short: string; emoji: string; tone: string }> = {
  // Kinds are categories, not statuses: neutral pills, told apart by emoji and word (so orange doesn't read as "warning").
  visit: { label: "Maintenance visit", short: "Visit", emoji: "🛠️", tone: TONE.neutral },
  equipment: { label: "Equipment service", short: "Equipment", emoji: "🧯", tone: TONE.neutral },
  renewal: { label: "Renewal / subscription", short: "Renewal", emoji: "🔁", tone: TONE.neutral },
};
export const MAINT_KINDS: MaintKind[] = ["visit", "equipment", "renewal"];

// -------------------------------------------- Maintenance: when it's due

/** Overdue is the exception (solid red); due this month or date-to-confirm need attention. */
export const MAINT_DUE_KIND: Record<"undated" | "overdue" | "month" | "soon" | "later", ToneKind> = {
  undated: "warning",
  overdue: "danger",
  month: "warning",
  soon: "neutral",
  later: "neutral",
};

// ------------------------------------------- Material deliveries, variations

export const DELIVERY_STATUS: Record<DeliveryStatus, StatusStyle> = {
  waiting: st("Waiting", "neutral"),
  ordered: st("Ordered", "info"),
  picked: st("Picked", "info"),
  partly_delivered: st("Partly delivered", "info"),
  delivered: st("Delivered", "success"),
  cancelled: st("Cancelled", "neutral"),
};

export const VARIATION_APPROVAL: Record<VariationApproval, StatusStyle> = {
  pending: st("Awaiting client approval", "warning"),
  approved: st("Approved by client", "success"),
  rejected: st("Rejected by client", "warning"),
};

// ------------------------------------------- Ticket SLA (reply / fix-by clock)

/** Overdue = SLA breached (solid red); due soon amber; paused grey; a booked visit blue. */
export const SLA_KIND = { overdue: "danger", soon: "warning", running: "neutral", paused: "neutral", visit: "info" } as const satisfies Record<string, ToneKind>;
