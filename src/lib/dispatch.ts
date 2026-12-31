/**
 * Schedule dispatch board (Prompt 13): one merged, time-ordered list of what's on — booked visits, maintenance
 * falling due, dated tasks and leave — for the Today & tomorrow timeline, the Week grid and the Day board
 * by technician, plus what still needs a slot. Pure: used on the server, in the browser and in tests.
 * No travel time is added or guessed: items show only the times they were booked with.
 */
import { ticketRef } from "@/lib/aftersales";
import { addDays } from "@/lib/maintenance";
import { bookingClashes, bookingTimes, leaveLabel, viewRange, type ScheduleView } from "@/lib/schedule";
import type { Booking, LeaveMark } from "@/types/aftersales";

export type BoardView = "next" | ScheduleView;
export const BOARD_VIEWS: { value: BoardView; label: string }[] = [
  { value: "next", label: "Today & tomorrow" },
  { value: "day", label: "Day" },
  { value: "week", label: "Week" },
  { value: "month", label: "Month" },
];
export const isBoardView = (v: unknown): v is BoardView => BOARD_VIEWS.some((x) => x.value === v);

export type BoardKind = "visit" | "maintenance" | "task" | "leave";
export const BOARD_TYPES: { value: BoardKind; label: string }[] = [
  { value: "visit", label: "Visits" },
  { value: "maintenance", label: "Maintenance due" },
  { value: "task", label: "Tasks" },
  { value: "leave", label: "Leave" },
];

export type BoardItem = {
  key: string;
  kind: BoardKind;
  day: string;
  /** "09:30" — null for things that last the day (a task due, maintenance due, a day off). */
  start: string | null;
  end: string | null;
  title: string;
  sub: string | null;
  /** Who it's for (user ids). Empty: nobody yet. */
  people: string[];
  projectId: string | null;
  href: string | null;
  bookingId?: string;
  /** Maintenance: the plan's book target key ("p:<id>"); booked already? */
  planKey?: string;
  booked?: boolean;
  /** Why it clashes (empty: no clash). */
  clashes: string[];
  done?: boolean;
};

/** The days a view covers. Today & tomorrow: today and the next day, whatever date is in the address. */
export function boardRange(view: BoardView, date: string, today: string) {
  if (view === "next") return { from: today, to: addDays(today, 1) };
  return viewRange(view, date);
}

// ---------------------------------------------------------------------------
// Building the items
// ---------------------------------------------------------------------------

export type TaskLite = { id: string; title: string; due: string; projectId: string | null; project: string | null; people: string[]; href: string };
export type DueLite = { key: string; plan_id: string; day: string; title: string; customer: string; site: string | null; assigned_to: string | null; booked: boolean; projectId: string | null };

export function boardItems(
  { bookings, leave, due, tasks }: { bookings: Booking[]; leave: LeaveMark[]; due: DueLite[]; tasks: TaskLite[] },
  names: (id: string) => string,
  siteProject: (siteId: string | null | undefined) => string | null = () => null,
): BoardItem[] {
  const live = bookings.filter((b) => b.status !== "cancelled");
  const out: BoardItem[] = live.map((b) => {
    const t = bookingTimes(b);
    return {
      key: `b:${b.id}`,
      kind: "visit",
      day: t.day,
      start: t.start,
      end: t.end,
      title: b.ticket ? `${ticketRef(b.ticket.number)} · ${b.plan?.title ?? b.ticket.subject}` : (b.plan?.title ?? "Visit"),
      sub: [b.customer?.name, b.mode === "remote" ? "Remote" : b.site?.name].filter(Boolean).join(" · ") || null,
      people: b.people,
      projectId: siteProject(b.site?.id),
      href: null,
      bookingId: b.id,
      clashes: b.status === "booked" ? bookingClashes(b, live, leave, names) : [],
      done: b.status === "done",
    };
  });
  for (const d of due)
    out.push({ key: `m:${d.key}:${d.day}`, kind: "maintenance", day: d.day, start: null, end: null, title: d.title, sub: [d.customer, d.site].filter(Boolean).join(" · ") || null, people: d.assigned_to ? [d.assigned_to] : [], projectId: d.projectId, href: `/aftersales/maintenance/${d.plan_id}`, planKey: d.key, booked: d.booked, clashes: [] });
  for (const t of tasks)
    out.push({ key: `t:${t.id}`, kind: "task", day: t.due, start: null, end: null, title: t.title, sub: t.project, people: t.people, projectId: t.projectId, href: t.href, clashes: [] });
  for (const l of leave)
    out.push({ key: `l:${l.user_id}:${l.day}:${l.part}`, kind: "leave", day: l.day, start: null, end: null, title: `${l.name ?? names(l.user_id)} · ${leaveLabel(l)}`, sub: null, people: [l.user_id], projectId: null, href: null, clashes: [] });
  return out;
}

// ---------------------------------------------------------------------------
// Filters (kept in the address and remembered on this device)
// ---------------------------------------------------------------------------

export type BoardFilters = { who: string; project: string; type: BoardKind | "" };

/** Whose: "me", "all" or a user id. Project and type narrow further; leave isn't tied to a project. */
export function filterItems(items: BoardItem[], f: BoardFilters, me: string): BoardItem[] {
  const person = f.who === "me" ? me : f.who === "all" ? null : f.who;
  return items.filter(
    (i) =>
      (!person || i.people.includes(person)) &&
      (!f.type || i.kind === f.type) &&
      (!f.project || i.projectId === f.project),
  );
}

/** The query kept for next time (view, whose, project, type — not the date). */
export function rememberedQuery(q: { view: BoardView | null; who: string; project?: string; type?: string }) {
  const p = new URLSearchParams();
  if (q.view) p.set("view", q.view);
  p.set("who", q.who);
  if (q.project) p.set("project", q.project);
  if (q.type) p.set("type", q.type);
  return p.toString();
}
export const BOARD_COOKIE = "orion_schedule";

// ---------------------------------------------------------------------------
// Ordering and grouping
// ---------------------------------------------------------------------------

const KIND_ORDER: Record<BoardKind, number> = { leave: 0, task: 1, maintenance: 2, visit: 3 };

/** One day in time order: who's off first, then the day's tasks and maintenance, then visits by time. */
export function dayOrder(items: BoardItem[]): BoardItem[] {
  return [...items].sort((a, b) => {
    if (!a.start !== !b.start) return a.start ? 1 : -1;
    if (a.start && b.start && a.start !== b.start) return a.start.localeCompare(b.start);
    return KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.title.localeCompare(b.title);
  });
}

export type AgendaRow = { day: string; items: BoardItem[] } | { gap: { from: string; to: string } };

/**
 * Days with something on, in order; a run of empty days becomes one "nothing" line. Days in `keep`
 * (today and tomorrow) always get their own heading, even when nothing is on.
 */
export function agendaDays(items: BoardItem[], from: string, to: string, keep: string[] = []): AgendaRow[] {
  const rows: AgendaRow[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const list = dayOrder(items.filter((i) => i.day === d));
    if (list.length || keep.includes(d)) rows.push({ day: d, items: list });
    else {
      const last = rows[rows.length - 1];
      if (last && "gap" in last) last.gap.to = d;
      else rows.push({ gap: { from: d, to: d } });
    }
  }
  return rows;
}

/**
 * The Day board: a column per technician (anyone with something that day, plus the team given), and
 * "Not given to anyone" first when anything is waiting for someone. Leave sits in its person's column.
 */
export function byPerson(items: BoardItem[], team: string[]): { person: string | null; items: BoardItem[] }[] {
  const ids = [...new Set([...team, ...items.flatMap((i) => i.people)])];
  const cols: { person: string | null; items: BoardItem[] }[] = ids.map((p) => ({ person: p, items: dayOrder(items.filter((i) => i.people.includes(p))) }));
  const nobody = dayOrder(items.filter((i) => !i.people.length));
  return nobody.length ? [{ person: null, items: nobody }, ...cols] : cols;
}

/** Busy first (most booked), then A–Z by the names given. */
export function sortColumns<T extends { person: string | null; items: BoardItem[] }>(cols: T[], names: (id: string) => string): T[] {
  return [...cols].sort((a, b) => (a.person === null ? -1 : b.person === null ? 1 : b.items.length - a.items.length || names(a.person).localeCompare(names(b.person))));
}

// ---------------------------------------------------------------------------
// Needs a slot
// ---------------------------------------------------------------------------

export type TicketNeed = { id: string; number: number; subject: string; customer: string | null; assigned_to: string | null };

/**
 * What's waiting for a time or a person: visits booked with nobody on them, maintenance due (or overdue)
 * with no visit booked, open tickets with no visit booked, and dated tasks nobody has.
 */
export function needsSlot(items: BoardItem[], tickets: TicketNeed[], bookings: Pick<Booking, "ticket_id" | "status">[]) {
  const bookedTickets = new Set(bookings.filter((b) => b.status !== "cancelled" && b.ticket_id).map((b) => b.ticket_id));
  return {
    nobody: items.filter((i) => i.kind === "visit" && !i.done && !i.people.length),
    maintenance: items.filter((i) => i.kind === "maintenance" && !i.booked),
    tickets: tickets.filter((t) => !bookedTickets.has(t.id)),
    tasks: items.filter((i) => i.kind === "task" && !i.people.length),
  };
}

export type SlotKind = "nobody" | "maintenance" | "tasks";
export const SLOT_LABEL: Record<SlotKind, [string, string]> = {
  nobody: ["visit with nobody on it", "visits with nobody on them"],
  maintenance: ["maintenance due, no visit booked", "maintenance due, no visit booked"],
  tasks: ["task nobody has", "tasks nobody has"],
};

/** Does this board item need someone or a booking (the rail's "On the board" kinds)? */
export function slotKind(i: BoardItem): SlotKind | null {
  if (i.kind === "visit" && !i.done && !i.people.length) return "nobody";
  if (i.kind === "maintenance" && !i.booked) return "maintenance";
  if (i.kind === "task" && !i.people.length) return "tasks";
  return null;
}

/**
 * The rail's summary of what's ON the board in the period shown (so its counts always match the board):
 * visits nobody is on, maintenance with no visit, tasks nobody has. The board's own filters apply.
 */
export function onBoardSlots(shown: BoardItem[], from: string, to: string): Record<SlotKind, number> {
  const out: Record<SlotKind, number> = { nobody: 0, maintenance: 0, tasks: 0 };
  for (const i of shown) {
    const k = i.day >= from && i.day <= to ? slotKind(i) : null;
    if (k) out[k]++;
  }
  return out;
}

/** The period the board shows, for the rail's heading: "Today & tomorrow", "This week · 11 – 17 Jan", … */
export function periodLabel(view: BoardView, date: string, today: string) {
  const f = (d: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { ...o, timeZone: "UTC" }).format(new Date(`${d}T12:00:00Z`));
  if (view === "next") return "Today & tomorrow";
  if (view === "day") return date === today ? "Today" : f(date, { weekday: "long", day: "numeric", month: "short" });
  if (view === "month") return f(date, { month: "long", year: "numeric" });
  const { from, to } = viewRange("week", date);
  const which = from <= today && today <= to ? "This week" : "Week";
  return `${which} · ${f(from, { day: "numeric", month: "short" })} – ${f(to, { day: "numeric", month: "short" })}`;
}

/** Visits that clash (a technician double-booked, or booked while off). */
export const clashing = (items: BoardItem[]) => items.filter((i) => i.clashes.length > 0);

/** "Wed 14 Jan" or "Wed 14 – Fri 16 Jan" for a gap. */
export function gapLabel(from: string, to: string) {
  const f = (d: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { ...o, timeZone: "UTC" }).format(new Date(`${d}T12:00:00Z`));
  return from === to ? f(from, { weekday: "short", day: "numeric", month: "short" }) : `${f(from, { weekday: "short", day: "numeric" })} – ${f(to, { weekday: "short", day: "numeric", month: "short" })}`;
}
