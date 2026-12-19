/** Aftersales Schedule helpers (pure — used on the server, in the browser and in tests). */
import { maltaDate, maltaTime } from "@/lib/attendance";
import { addDays, monthGrid } from "@/lib/maintenance";
import type { Booking, LeaveMark } from "@/types/aftersales";

export type ScheduleView = "day" | "week" | "month";
export const SCHEDULE_VIEWS: { value: ScheduleView; label: string }[] = [
  { value: "day", label: "Day" },
  { value: "week", label: "Week" },
  { value: "month", label: "Month" },
];

/** How long a visit takes — quick choices in the Book dialog. */
export const DURATIONS: { min: number; label: string }[] = [
  { min: 30, label: "30 min" },
  { min: 60, label: "1 h" },
  { min: 90, label: "1½ h" },
  { min: 120, label: "2 h" },
  { min: 180, label: "3 h" },
  { min: 240, label: "4 h" },
  { min: 480, label: "Full day" },
];

/** "1 h 30 min", "45 min", "8 h". */
export function durationLabel(min: number) {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return [h ? `${h} h` : "", m ? `${m} min` : ""].filter(Boolean).join(" ") || "0 min";
}

/** Monday of the week the day is in. */
export function weekStart(day: string) {
  const weekday = (new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7;
  return addDays(day, -weekday);
}

/** The days a view shows (inclusive). The month view covers its whole 6-week grid. */
export function viewRange(view: ScheduleView, day: string): { from: string; to: string } {
  if (view === "day") return { from: day, to: day };
  if (view === "week") {
    const from = weekStart(day);
    return { from, to: addDays(from, 6) };
  }
  const [y, m] = day.split("-").map(Number);
  const grid = monthGrid(y, m);
  return { from: grid[0], to: grid[41] };
}

/** The next / previous day, week or month. */
export function shiftDate(view: ScheduleView, day: string, dir: 1 | -1) {
  if (view === "day") return addDays(day, dir);
  if (view === "week") return addDays(day, 7 * dir);
  const [y, m] = day.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + dir, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-01`;
}

/** A booking's day and times on the Malta clock. */
export function bookingTimes(b: Pick<Booking, "starts_at" | "ends_at">) {
  return {
    day: maltaDate(b.starts_at),
    start: maltaTime(b.starts_at),
    end: maltaTime(b.ends_at),
    minutes: Math.round((new Date(b.ends_at).getTime() - new Date(b.starts_at).getTime()) / 60000),
  };
}

/** "Day off", "Morning off", "Afternoon off", "Off 3 h". */
export function leaveLabel(l: Pick<LeaveMark, "part" | "hours">) {
  return l.part === "am" ? "Morning off" : l.part === "pm" ? "Afternoon off" : l.part === "hours" ? `Off ${Number(l.hours)} h` : "Day off";
}

/** Does the leave cover (part of) this time on that day? Hours-leave has no time, so it always counts. */
function leaveOverlaps(l: LeaveMark, start: string, end: string) {
  if (l.part === "am") return start < "13:00";
  if (l.part === "pm") return end > "12:00";
  return true;
}

/**
 * Warnings before booking: a technician already booked at that time, or on leave.
 * `names` turns user ids into names.
 */
export function bookingClashes(
  candidate: { id?: string; starts_at: string; ends_at: string; people: string[] },
  others: Pick<Booking, "id" | "starts_at" | "ends_at" | "people" | "status">[],
  leave: LeaveMark[],
  names: (id: string) => string,
): string[] {
  const out: string[] = [];
  const s = new Date(candidate.starts_at).getTime();
  const e = new Date(candidate.ends_at).getTime();
  const t = bookingTimes(candidate);
  for (const p of candidate.people) {
    const busy = others.find(
      (o) => o.id !== candidate.id && o.status === "booked" && o.people.includes(p) && new Date(o.starts_at).getTime() < e && new Date(o.ends_at).getTime() > s,
    );
    if (busy) {
      const bt = bookingTimes(busy);
      out.push(`${names(p)} is already booked ${bt.start}–${bt.end}`);
    }
    const off = leave.find((l) => l.user_id === p && l.day === t.day && leaveOverlaps(l, t.start, t.end));
    if (off) out.push(`${names(p)}: ${leaveLabel(off).toLowerCase()} that day`);
  }
  return out;
}

/** Bookings for one day, earliest first. */
export function bookingsOn(bookings: Booking[], day: string) {
  return bookings.filter((b) => bookingTimes(b).day === day).sort((a, b) => a.starts_at.localeCompare(b.starts_at));
}
