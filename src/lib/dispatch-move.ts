/**
 * Drag-and-drop dispatch (Prompt 22): what can be picked up on the Schedule, where it can go, what a drop
 * would change and what it warns about. Pure — used by the board, the Move / Assign dialog and tests.
 *
 * Nothing here saves: a booked visit goes through saveBooking (the Book dialog's own checked path), a task
 * through the task actions, and anything that needs more detail (maintenance due, a ticket with no visit)
 * opens the Book dialog filled in for review. No travel time, crews or automatic assignment.
 */
import { maltaLocalToISO } from "@/lib/attendance";
import type { BoardItem } from "@/lib/dispatch";
import { bookingClashes, bookingTimes, durationLabel, leaveLabel } from "@/lib/schedule";
import type { Booking, LeaveMark } from "@/types/aftersales";

/** Booking times are quarter hours (the Book dialog's time list, 06:00–21:45). */
export const SNAP_MIN = 15;
export const DAY_START = 6 * 60;
export const DAY_END = 22 * 60;

export const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
export const toHHMM = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

/** Round to the nearest quarter hour, kept inside the bookable day (a start no later than 21:45). */
export function snapStart(min: number): number {
  const m = Math.round(min / SNAP_MIN) * SNAP_MIN;
  return Math.min(DAY_END - SNAP_MIN, Math.max(DAY_START, m));
}

/** Where something is dropped: a day, a person's column (Day board) and a time (null: the "All day" row). */
export type DropTarget = { day: string; person: string | null; time: string | null; columns: "person" | "day" };

/** The board's facts a drop is checked against. */
export type MoveContext = {
  bookings: Booking[];
  /** People who can go on visits (the Aftersales team). */
  bookable: Set<string>;
  /** Technician, manager or administrator with Aftersales (the Book dialog's rule). */
  canBook: boolean;
  /** Managers and administrators give tasks to people (the task actions' rule). */
  canAssignTasks: boolean;
};

export type Plan =
  | { kind: "booking"; booking: Booking; date: string; time: string; minutes: number; people: string[] }
  | { kind: "task"; item: BoardItem; due: string; assign: string | null }
  /** Needs the Book dialog: what for, and what's known from the drop. */
  | { kind: "book"; date: string; time: string | null; person: string | null }
  | { kind: "none" }
  | { kind: "blocked"; reason: string };

/** Something from "Needs a slot" that isn't on the board: a ticket with no visit. */
export type TicketDrag = { kind: "ticket"; key: string; title: string; assigned_to: string | null };
export type Dragged = { item: BoardItem; from: string | null } | { ticket: TicketDrag };

/** Why this can't be picked up (null: it can). Said on hover and to screen readers. */
export function pickUpBlock(d: Dragged, ctx: MoveContext): string | null {
  if ("ticket" in d) return ctx.canBook ? null : "Only technicians, managers and administrators with Aftersales book visits.";
  const i = d.item;
  if (i.kind === "leave") return "Leave is changed in Time & Attendance, not on the Schedule.";
  if (i.kind === "visit") {
    if (!ctx.canBook) return "Only technicians, managers and administrators with Aftersales move visits.";
    const b = ctx.bookings.find((x) => x.id === i.bookingId);
    if (!b) return "This visit isn't loaded — refresh the page.";
    if (b.status === "done") return "This visit has been done — it can't be moved.";
    if (b.status !== "booked") return "This visit was cancelled — it can't be moved.";
    return null;
  }
  if (i.kind === "maintenance") {
    if (!ctx.canBook) return "Only technicians, managers and administrators with Aftersales book visits.";
    return i.booked ? "A visit is already booked for this — move the visit instead." : null;
  }
  // Tasks
  if (!ctx.canAssignTasks) return "Only managers give tasks to people.";
  if (i.people.length) return "Only tasks nobody has yet can be dragged here — open the task to change it.";
  return null;
}

const uniq = (xs: string[]) => [...new Set(xs)];
const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));

/** What dropping it there would do. Never guesses: missing details open the Book dialog. */
export function planDrop(d: Dragged, t: DropTarget, ctx: MoveContext, names: (id: string) => string): Plan {
  const block = pickUpBlock(d, ctx);
  if (block) return { kind: "blocked", reason: block };
  const notBookable = t.person && !ctx.bookable.has(t.person) ? `${names(t.person)} isn't in the Aftersales team, so can't go on visits.` : null;

  if ("ticket" in d || d.item.kind === "maintenance") {
    if (notBookable) return { kind: "blocked", reason: notBookable };
    const assigned = "ticket" in d ? d.ticket.assigned_to : (d.item.people[0] ?? null);
    const person = t.columns === "person" ? t.person : assigned && ctx.bookable.has(assigned) ? assigned : null;
    return { kind: "book", date: t.day, time: t.time, person };
  }
  const i = d.item;
  if (i.kind === "task") {
    if (t.columns === "person" && !t.person) return { kind: "none" };
    const assign = t.columns === "person" ? t.person : null;
    if (!assign && t.day === i.day) return { kind: "none" };
    return { kind: "task", item: i, due: t.day, assign };
  }
  // A booked visit.
  const b = ctx.bookings.find((x) => x.id === i.bookingId)!;
  const was = bookingTimes(b);
  let people = b.people;
  if (t.columns === "person") {
    if (notBookable) return { kind: "blocked", reason: notBookable };
    const rest = d.from ? people.filter((p) => p !== d.from) : people;
    people = t.person ? uniq([...rest, t.person]) : rest;
  }
  const time = t.time ?? was.start;
  if (t.day === was.day && time === was.start && sameSet(people, b.people)) return { kind: "none" };
  return { kind: "booking", booking: b, date: t.day, time, minutes: was.minutes, people };
}

/** The visit's new start and end, as saved (Malta clock → UTC). */
export function planTimes(p: { date: string; time: string; minutes: number }) {
  const starts_at = maltaLocalToISO(`${p.date}T${p.time}`)!;
  const ends_at = new Date(new Date(starts_at).getTime() + p.minutes * 60000).toISOString();
  return { starts_at, ends_at };
}

const dayText = (d: string) => new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${d}T12:00:00Z`));

export type Preview = { who: string; when: string; duration: string | null; warnings: string[]; text: string };

/** What the drop would do — person, date, start–end, duration — and its clash or leave warnings. */
export function previewOf(plan: Plan, ctx: MoveContext, leave: LeaveMark[], names: (id: string) => string): Preview | null {
  if (plan.kind === "booking") {
    const { starts_at, ends_at } = planTimes(plan);
    const end = bookingTimes({ starts_at, ends_at }).end;
    const warnings = bookingClashes({ id: plan.booking.id, starts_at, ends_at, people: plan.people }, ctx.bookings, leave, names);
    const who = plan.people.length ? plan.people.map(names).join(", ") : "Nobody yet";
    const when = `${dayText(plan.date)} · ${plan.time}–${end}`;
    const duration = durationLabel(plan.minutes);
    return { who, when, duration, warnings, text: [who, when, duration, ...warnings].join(" · ") };
  }
  if (plan.kind === "task") {
    const person = plan.assign;
    const off = person ? leave.find((l) => l.user_id === person && l.day === plan.due && l.part === "day") : undefined;
    const warnings = off ? [`${names(person!)}: ${leaveLabel(off).toLowerCase()} that day`] : [];
    const who = person ? names(person) : plan.item.people.length ? plan.item.people.map(names).join(", ") : "Nobody yet";
    const when = `Due ${dayText(plan.due)}`;
    return { who, when, duration: null, warnings, text: [who, when, ...warnings].join(" · ") };
  }
  if (plan.kind === "book") {
    const who = plan.person ? names(plan.person) : "Choose who";
    const when = `${dayText(plan.date)}${plan.time ? ` · ${plan.time}` : ""}`;
    return { who, when, duration: null, warnings: [], text: `${who} · ${when} · opens Book a visit to check the details` };
  }
  return null;
}

/** "Visit moved to Fri 2 Jan 10:00 · Tina" — said after a move, and in the Undo toast. */
export function movedText(plan: Extract<Plan, { kind: "booking" | "task" }>, names: (id: string) => string) {
  if (plan.kind === "task") return plan.assign ? `Task given to ${names(plan.assign)}${plan.due !== plan.item.day ? `, due ${dayText(plan.due)}` : ""}` : `Task now due ${dayText(plan.due)}`;
  const who = plan.people.length ? plan.people.map(names).join(", ") : "nobody";
  return `Visit moved to ${dayText(plan.date)} ${plan.time} · ${who}`;
}

/** The visit as it is now (what a move expects to find, and what Undo puts back). */
export function bookingState(b: Pick<Booking, "starts_at" | "ends_at" | "people">) {
  const t = bookingTimes(b);
  return { date: t.day, time: t.start, minutes: t.minutes, people: [...b.people] };
}

/** What a draggable card says on hover and focus. */
export const MOVE_HINT = "Drag to move · M for Move / Assign";

/**
 * The hours the grid shows: the bookable day (06:00–22:00), stretched to the hour to fit any visit that
 * starts earlier or runs later — nothing is hidden or squashed to the edge.
 */
export function gridHours(spans: { start: number; end: number }[]) {
  let from = DAY_START;
  let to = DAY_END;
  for (const sp of spans) {
    from = Math.min(from, Math.floor(sp.start / 60) * 60);
    to = Math.max(to, Math.min(24 * 60, Math.ceil(sp.end / 60) * 60));
  }
  return { from, to };
}

/** Lines of 16px text that fit a card of this height (1px border and 4px padding, top and bottom). */
export const cardLines = (h: number) => Math.max(1, Math.floor((h - 10) / 16));
