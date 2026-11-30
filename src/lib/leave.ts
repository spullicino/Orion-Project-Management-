/** Time & Attendance leave: pure helpers (browser, server and tests). */

export type LeaveUnit = "day" | "half_am" | "half_pm" | "hours";
export type LeaveStatus = "pending" | "approved" | "partly_approved" | "rejected" | "cancelled";
export type LeaveDayStatus = "pending" | "approved" | "rejected" | "cancelled";

export type LeaveRequest = {
  id: string;
  user_id: string;
  type_id: string;
  start_date: string;
  end_date: string;
  unit: LeaveUnit;
  note: string | null;
  status: LeaveStatus;
  requested_by: string | null;
  decided_by: string | null;
  decided_at: string | null;
  decision_note: string | null;
  certificate_path: string | null;
  certificate_name: string | null;
  created_at: string;
  days: { day: string; hours: number; status: LeaveDayStatus }[];
};

export type LeaveBalance = { year: number; allowance: number; adjustments: number; taken: number; booked: number; pending: number; remaining: number; daily_hours: number };

export const UNIT_LABEL: Record<LeaveUnit, string> = { day: "Full days", half_am: "Half day — morning", half_pm: "Half day — afternoon", hours: "Some hours" };
export const STATUS_LABEL: Record<LeaveStatus, string> = {
  pending: "Waiting for approval",
  approved: "Approved",
  partly_approved: "Partly approved",
  rejected: "Not approved",
  cancelled: "Cancelled",
};

const addDays = (d: string, n: number) => {
  const x = new Date(`${d}T12:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};
const isoWeekday = (d: string) => ((new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;

/** The working days a request would cover (same rules as the database: non-working days and public holidays skipped). */
export function leaveDays(from: string, to: string, workDays: number[], holidays: Set<string>): string[] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || to < from) return [];
  const out: string[] = [];
  for (let d = from, i = 0; d <= to && i < 400; d = addDays(d, 1), i++) {
    if (workDays.includes(isoWeekday(d)) && !holidays.has(d)) out.push(d);
  }
  return out;
}

/** The hours one day of leave counts for. */
export function hoursPerDay(unit: LeaveUnit, dailyHours: number, hours?: number | null) {
  if (unit === "day") return dailyHours;
  if (unit === "hours") return hours ?? 0;
  return Math.round((dailyHours / 2) * 100) / 100;
}

/** 36 h with 8-hour days → "36 h (4.5 days)". */
export function hoursAndDays(hours: number, dailyHours: number) {
  const h = Math.round(hours * 100) / 100;
  const d = Math.round((hours / (dailyHours || 8)) * 10) / 10;
  return `${h} h (${d} ${d === 1 ? "day" : "days"})`;
}

const fmt = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const fmtShort = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
/** "7 Dec 2026" · "7 – 9 Dec 2026". */
export function datesLabel(from: string, to: string) {
  const a = new Date(`${from}T12:00:00Z`);
  const b = new Date(`${to}T12:00:00Z`);
  return from === to ? fmt.format(a) : `${fmtShort.format(a)} – ${fmt.format(b)}`;
}

/** Whether the employee can still cancel it themselves (pending, or approved but not started). */
export const canCancelOwn = (r: Pick<LeaveRequest, "status" | "start_date">, today: string) =>
  r.status === "pending" || ((r.status === "approved" || r.status === "partly_approved") && r.start_date > today);
