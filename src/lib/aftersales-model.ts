/**
 * Aftersales words and homes (Prompt 12), shared by the screens and tests (no server-only code).
 *
 * - A **ticket** is the problem: who it's for (client, site, asset), how urgent (priority, SLA),
 *   who owns it, and how it ended (outcome).
 * - A **visit** is one trip (or remote session) to work on it: date and time, technician, travel and
 *   arrival, work done, photos, materials and the customer's sign-off. A ticket can have several.
 */
import { bookingTimes } from "@/lib/schedule";
import type { Booking } from "@/types/aftersales";

export const CLIENTS_AND_SITES = "Clients & sites";
export const CLIENTS_HOME = "/clients";
export const clientHref = (id: string) => `/clients/${id}`;
export const VISITS_HOME = "/aftersales/visits";

export const TICKET_MEANS = "A ticket is the problem — client, site, asset, priority, SLA, owner and outcome.";
export const VISIT_MEANS = "A visit is one trip to work on it — date and time, technician, travel and arrival, work done, photos, materials and sign-off.";

/** The fields that make up a ticket and a visit, in the order the pages show them. */
export const TICKET_FIELDS = ["Problem", "Client", "Site", "Asset", "Priority", "SLA", "Owner", "Outcome"] as const;
export const VISIT_FIELDS = ["Date & time", "Technician", "Travel & arrival", "Work done", "Photos", "Materials", "Sign-off"] as const;

/** The Aftersales tabs. Visits (not "Schedule": that's the calendar in the top bar); clients live in Clients & sites. */
export const AFTERSALES_TABS = [
  { href: "/aftersales", label: "Tickets" },
  { href: VISITS_HOME, label: "Visits" },
  { href: "/aftersales/maintenance", label: "Maintenance" },
  { href: "/aftersales/report", label: "Report" },
  { href: "/aftersales/settings", label: "Settings" },
] as const;

/** Report and Settings: for Aftersales managers, and managers / administrators by role (Prompt 16B). */
export const AFTERSALES_MANAGE_HREFS: readonly string[] = ["/aftersales/report", "/aftersales/settings"];
export function canManageAftersales(role: string, level: string | null): boolean {
  return level === "manager" || role === "manager" || role === "admin";
}
/** The tabs this person sees: everyone with Aftersales gets Tickets, Visits and Maintenance. */
export function aftersalesTabsFor(canManage: boolean) {
  return AFTERSALES_TABS.filter((t) => canManage || !AFTERSALES_MANAGE_HREFS.includes(t.href));
}

/** Booked visits split for the Visits page: today, coming up, and past ones nobody started (to sort out). */
export function visitBuckets(bookings: Booking[], today: string) {
  const day = (b: Booking) => bookingTimes(b).day;
  const live = bookings.filter((b) => b.status !== "cancelled");
  return {
    today: live.filter((b) => day(b) === today),
    upcoming: live.filter((b) => day(b) > today),
    missed: live.filter((b) => day(b) < today && b.status === "booked"),
  };
}

/** Where a booked visit opens: its visit report once started, else its ticket, else its maintenance plan. */
export function bookingHref(b: Pick<Booking, "visit_id" | "ticket" | "plan">) {
  if (b.ticket && b.visit_id) return `/aftersales/tickets/${b.ticket.number}/visits/${b.visit_id}`;
  if (b.ticket) return `/aftersales/tickets/${b.ticket.number}`;
  if (b.plan) return `/aftersales/maintenance/${b.plan.id}`;
  return VISITS_HOME;
}

/** Each client's next booked visit from now (soonest first), for the Clients & sites rows. */
export function nextVisitByClient(bookings: Pick<Booking, "starts_at" | "status" | "customer">[], nowIso: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const b of [...bookings].sort((x, y) => x.starts_at.localeCompare(y.starts_at))) {
    if (b.status !== "booked" || !b.customer || b.starts_at < nowIso || out[b.customer.id]) continue;
    out[b.customer.id] = b.starts_at;
  }
  return out;
}

/** "Today 09:30", "Tomorrow 14:00", "Thu 15 Jan" — a next visit, short. */
export function shortWhen(iso: string, today: string) {
  const t = bookingTimes({ starts_at: iso, ends_at: iso });
  const diff = Math.round((Date.parse(`${t.day}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86400000);
  if (diff === 0) return `Today ${t.start}`;
  if (diff === 1) return `Tomorrow ${t.start}`;
  return new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${t.day}T12:00:00Z`));
}

// ---------------------------------------------------------------------------
// Maintenance table (computers): sortable columns.
// ---------------------------------------------------------------------------

export type MaintSortKey = "due" | "client" | "frequency" | "title";
export const MAINT_COLUMNS: { key: MaintSortKey; label: string }[] = [
  { key: "title", label: "Plan" },
  { key: "client", label: "Client & site" },
  { key: "frequency", label: "Frequency" },
  { key: "due", label: "Due" },
];
export type MaintSortable = { title: string; customer: string; site: string | null; due: string | null; everyMonths: number | null };

/** Sorted copy. Due: soonest (most overdue) first, plans with no date last. Others A–Z / shortest first. */
export function sortMaintTable<T extends MaintSortable>(rows: T[], key: MaintSortKey, dir: "asc" | "desc" = "asc"): T[] {
  const s = dir === "asc" ? 1 : -1;
  const cmp = (a: T, b: T): number => {
    if (key === "due") {
      if (!a.due || !b.due) return a.due === b.due ? 0 : a.due ? -1 : 1; // no date stays last either way
      return s * a.due.localeCompare(b.due);
    }
    if (key === "frequency") {
      if (a.everyMonths == null || b.everyMonths == null) return a.everyMonths === b.everyMonths ? 0 : a.everyMonths == null ? 1 : -1;
      return s * (a.everyMonths - b.everyMonths);
    }
    if (key === "client") return s * `${a.customer} ${a.site ?? ""}`.localeCompare(`${b.customer} ${b.site ?? ""}`);
    return s * a.title.localeCompare(b.title);
  };
  return [...rows].sort((a, b) => cmp(a, b) || a.title.localeCompare(b.title));
}

export const MAINTENANCE_HOME = "/aftersales/maintenance";

/**
 * Book visit: the Schedule's form for this plan, on its due date (today if that's past). Cancel comes back
 * to `back` — Maintenance as it was (its sort, direction, filters and search).
 */
export function bookHref(planId: string, due: string | null, today: string, back: string = MAINTENANCE_HOME) {
  const day = due && due > today ? due : today;
  return `/schedule?${new URLSearchParams({ book: "1", plan: planId, date: day, back })}`;
}

/** Where Cancel may go back to: only a Maintenance address (never another site or page). "maintenance": the plain list. */
export function maintenanceReturn(back: string | null | undefined): string | null {
  if (!back) return null;
  if (back === "maintenance") return MAINTENANCE_HOME;
  return /^\/aftersales\/maintenance(\?[A-Za-z0-9_\-.~%&=+]*)?$/.test(back) ? back : null;
}
