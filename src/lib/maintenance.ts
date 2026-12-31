/** Maintenance plans (Aftersales): repeats, due groups and labels. Dates are YYYY-MM-DD. */

export type MaintKind = "visit" | "equipment" | "renewal";
export type MaintUnit = "weeks" | "months" | "years";
export type MaintStatus = "active" | "paused" | "ended";

// Labels and colours live in lib/status.ts (one place for every status).
export { MAINT_KIND, MAINT_KINDS } from "@/lib/status";

const pad = (n: number) => String(n).padStart(2, "0");
const parts = (iso: string) => iso.split("-").map(Number) as [number, number, number];
const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate(); // m is 1-12
export const isoDate = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;

/** Add days (can be negative). */
export function addDays(iso: string, days: number) {
  const [y, m, d] = parts(iso);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return isoDate(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

/** Add months, keeping the day but never past the month's end (31 Jan + 1 month = 28/29 Feb) — like Postgres. */
export function addMonths(iso: string, months: number) {
  const [y, m, d] = parts(iso);
  const total = y * 12 + (m - 1) + months;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  return isoDate(ny, nm, Math.min(d, daysIn(ny, nm)));
}

/** The next date of a repeat, or null when the plan happens once. Same as app.maint_next() in the database. */
export function nextDate(from: string, unit: MaintUnit | null, count: number | null): string | null {
  if (!unit || !count) return null;
  if (unit === "weeks") return addDays(from, 7 * count);
  return addMonths(from, unit === "months" ? count : 12 * count);
}

/** Whole days from a to b (b − a). */
export function daysBetween(a: string, b: string) {
  const [ay, am, ad] = parts(a);
  const [by, bm, bd] = parts(b);
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86_400_000);
}

/** "Every 6 months", "Every year", "Every 2 weeks", "Once". */
export function repeatLabel(unit: MaintUnit | null, count: number | null) {
  if (!unit || !count) return "Once";
  const one = unit.slice(0, -1);
  return count === 1 ? `Every ${one}` : `Every ${count} ${unit}`;
}

export type DueGroup = "undated" | "overdue" | "month" | "soon" | "later";
/**
 * Date to confirm (no date yet — waiting for the client), Overdue (before today), Due this month (by the end of this month, or within its
 * reminder days), Coming up (the next 3 months) and Later.
 */
export function dueGroup(due: string | null, today: string, remindDays = 14): DueGroup {
  if (!due) return "undated";
  if (due < today) return "overdue";
  const [y, m] = parts(today);
  const monthEnd = isoDate(y, m, daysIn(y, m));
  if (due <= monthEnd || daysBetween(today, due) <= remindDays) return "month";
  if (due <= addMonths(today, 3)) return "soon";
  return "later";
}
/** A plan's group on the Maintenance list — Today counts with the same rule, so the numbers match. */
export const planGroup = (p: { next_due: string | null; due: string | null; remind_days?: number | null }, today: string) =>
  dueGroup(p.next_due ? p.due : null, today, p.remind_days ?? 14);
/** ?show= on the Maintenance list (Today's links): one group only. */
export const pickDueGroup = (v: string | null | undefined): DueGroup | null => (["undated", "overdue", "month", "soon", "later"] as const).find((g) => g === v) ?? null;
export const DUE_GROUPS: { key: DueGroup; label: string }[] = [
  { key: "undated", label: "Date to confirm" },
  { key: "overdue", label: "Overdue" },
  { key: "month", label: "Due this month" },
  { key: "soon", label: "Coming up (next 3 months)" },
  { key: "later", label: "Later" },
];

/** "Due today", "Due in 5 days", "Overdue by 3 days", "Due in 2 months" — or "Date to confirm" when there's no date yet. */
export function dueLabel(due: string | null, today: string) {
  if (!due) return "Date to confirm";
  const n = daysBetween(today, due);
  if (n === 0) return "Due today";
  if (n === 1) return "Due tomorrow";
  if (n === -1) return "Overdue by 1 day";
  if (n < 0) return `Overdue by ${-n} days`;
  if (n < 45) return `Due in ${n} days`;
  const months = Math.round(n / 30.4);
  if (months === 1) return "Due in a month";
  return months < 18 ? `Due in ${months} months` : `Due in ${Math.round(n / 365)} years`;
}

/**
 * The dates a plan falls on between `from` and `to` (inclusive), starting from its
 * next due date and repeating — for the calendar. Capped so a weekly plan can't run away.
 */
export function occurrences(plan: { next_due: string | null; every_unit: MaintUnit | null; every_count: number | null }, from: string, to: string, max = 60) {
  const out: string[] = [];
  let d: string | null = plan.next_due;
  let guard = 0;
  while (d && d <= to && guard++ < 1000) {
    if (d >= from) {
      out.push(d);
      if (out.length >= max) break;
    }
    d = nextDate(d, plan.every_unit, plan.every_count);
  }
  return out;
}

/** The 6-week grid of a month (Monday first) for the calendar. */
export function monthGrid(year: number, month: number) {
  const first = isoDate(year, month, 1);
  const weekday = (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7; // Monday = 0
  const start = addDays(first, -weekday);
  return Array.from({ length: 42 }, (_, i) => addDays(start, i));
}
