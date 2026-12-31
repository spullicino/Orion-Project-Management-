/** Aftersales (support tickets): labels, colours and small helpers shared by screens and server. */
import type { TicketPriority, TicketStatus } from "@/types/database";

export const ticketRef = (n: number) => `OGT-${n}`;

/**
 * Emails with pasted images leave "[cid:image001.png@01DA…]" where each picture was. They mean nothing
 * here, so they're hidden when a message or preview is shown (the stored text is unchanged).
 */
export function hideCidPlaceholders(text: string): string {
  if (!/\[cid:/i.test(text)) return text;
  return text
    .replace(/\[cid:[^\]]*\]/gi, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
/** "OGT-1024", "ogt 1024" or "1024" → 1024 (the old "TKT-1024" works too). */
export function parseTicketRef(s: string): number | null {
  const m = /^\s*(?:(?:ogt|tkt)[\s-]*)?(\d{1,9})\s*$/i.exec(s);
  return m ? Number(m[1]) : null;
}

// Labels and colours live in lib/status.ts (one place for every status).
export { OPEN_TICKET_STATUSES as OPEN_STATUSES, TICKET_PRIORITIES, TICKET_PRIORITY, TICKET_STATUS, TICKET_STATUSES } from "@/lib/status";

/** Under warranty on this date? null when no warranty end date is known. */
export function warrantyState(warrantyEnd: string | null | undefined, today: string): "in" | "ended" | null {
  if (!warrantyEnd) return null;
  return warrantyEnd >= today ? "in" : "ended";
}

/** The lists on the Tickets page: saved views. `extra` ones are reached from Today's links (their tab shows while open). */
export type TicketView = "open" | "new" | "unassigned" | "today" | "overdue" | "waiting" | "mine" | "all" | "unscheduled" | "due_soon" | "done";
export const TICKET_VIEWS: { value: TicketView; label: string; extra?: true }[] = [
  { value: "open", label: "Open" },
  { value: "new", label: "New" },
  { value: "unassigned", label: "Unassigned" },
  { value: "today", label: "Today" },
  { value: "overdue", label: "Overdue" },
  { value: "waiting", label: "Waiting" },
  { value: "mine", label: "Mine" },
  { value: "all", label: "All" },
  { value: "unscheduled", label: "Not scheduled", extra: true },
  { value: "due_soon", label: "Due soon", extra: true },
  { value: "done", label: "Resolved & closed", extra: true },
];

// ---------------------------------------------------------------------------
// Response targets
// ---------------------------------------------------------------------------
export type SlaFields = {
  status: TicketStatus;
  first_response_at: string | null;
  first_response_due: string | null;
  resolve_due: string | null;
  paused_since: string | null;
  /** A booked visit stops the clock until it's over (database update 0068). */
  visit_at?: string | null;
  visit_until?: string | null;
};
export type SlaInfo = { kind: "first" | "resolve"; due: string; overdue: boolean; soon: boolean; paused: boolean; label: string; visit?: boolean };

/** "Tue 29 Dec, 09:00" on the Malta clock. */
const visitWhen = (iso: string) => {
  const d = new Date(iso);
  const day = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "Europe/Malta" }).format(d);
  const time = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Europe/Malta" }).format(d);
  return `${day}, ${time}`;
};

/** "45 min", "3 h", "2 days" (clock time, rounded). */
export function roughDuration(ms: number): string {
  const min = Math.max(1, Math.round(Math.abs(ms) / 60_000));
  if (min < 60) return `${min} min`;
  const h = Math.round(min / 60);
  if (h < 48) return `${h} h`;
  const d = Math.round(h / 24);
  return d === 1 ? "1 day" : `${d} days`;
}

/** What's next for an open ticket: its first reply, or else getting it fixed. null when resolved/closed. */
export function slaInfo(t: SlaFields, nowMs: number): SlaInfo | null {
  if (t.status === "resolved" || t.status === "closed") return null;
  // A visit is booked: the clock is stopped until it's over — show the visit instead.
  if (t.status !== "waiting" && t.visit_at && t.visit_until && new Date(t.visit_until).getTime() > nowMs) {
    return { kind: "resolve", due: t.visit_until, overdue: false, soon: false, paused: true, visit: true, label: `Visit ${visitWhen(t.visit_at)}` };
  }
  const kind = !t.first_response_at && t.first_response_due ? "first" : "resolve";
  const due = kind === "first" ? t.first_response_due : t.resolve_due;
  if (!due) return null;
  const paused = !!t.paused_since;
  const left = new Date(due).getTime() - nowMs;
  const overdue = !paused && left <= 0;
  const soon = !paused && !overdue && left < 2 * 3_600_000;
  const what = kind === "first" ? "Reply" : "Fix";
  const label = paused ? (t.status === "waiting" ? "Clock stopped — waiting for customer" : "Clock stopped") : overdue ? `${what} overdue by ${roughDuration(left)}` : `${what} due in ${roughDuration(left)}`;
  return { kind, due, overdue, soon, paused, label };
}

/** Did a closed-out ticket meet its targets? (For the report.) null = can't tell yet. */
export function metTargets(t: SlaFields & { resolved_at: string | null }, nowMs: number) {
  const firstOk = t.first_response_due
    ? t.first_response_at
      ? t.first_response_at <= t.first_response_due
      : new Date(t.first_response_due).getTime() > nowMs
        ? null
        : false
    : null;
  const fixOk = t.resolve_due
    ? t.resolved_at
      ? new Date(t.resolved_at).getTime() <= new Date(t.resolve_due).getTime()
      : t.paused_since || new Date(t.resolve_due).getTime() > nowMs
        ? null
        : false
    : null;
  return { firstOk, fixOk };
}

export const TARGET_PRIORITIES: { value: TicketPriority; label: string }[] = [
  { value: "urgent", label: "Urgent" },
  { value: "high", label: "High" },
  { value: "normal", label: "Normal" },
  { value: "low", label: "Low" },
];
