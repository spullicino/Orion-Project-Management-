import { hideCidPlaceholders } from "@/lib/aftersales";
import { hasRole } from "@/lib/auth/roles";
import { maltaDate, OPEN_SHIFT_LIMIT_H } from "@/lib/attendance";
import type { AppRole } from "@/types/database";

/**
 * Today — the one home screen. Three views over the existing user levels (no new roles):
 * - mine:    my punch, my next job, my day, my unscheduled work, my daily update (everyone);
 * - crew:    dispatch, who is in, blockers, today's board (managers — they run crews);
 * - company: decisions, risks, today's operation, what changed (administrators — the office).
 * Each person opens on the view for their level and can switch to the ones below it.
 */
export type TodayView = "mine" | "crew" | "company";

export const VIEW_LABEL: Record<TodayView, string> = { mine: "My day", crew: "Crew", company: "Company" };

export function todayViews(role: AppRole | null | undefined): TodayView[] {
  if (hasRole(role, "admin")) return ["company", "crew", "mine"];
  if (hasRole(role, "manager")) return ["crew", "mine"];
  return ["mine"];
}

/** The view asked for in the address (?view=), if this person may see it; else their own. */
export function pickView(role: AppRole | null | undefined, asked?: string | null): TodayView {
  const views = todayViews(role);
  return views.find((v) => v === asked) ?? views[0];
}

// ---------------------------------------------------------------------------
// My day
// ---------------------------------------------------------------------------
export type TodayItem = {
  key: string;
  kind: "visit" | "ticket" | "task" | "maintenance" | "follow_up" | "opportunity" | "tender";
  title: string;
  /** ISO start/end for booked visits; null for work that is only due today. */
  start: string | null;
  end: string | null;
  customer?: string | null;
  site?: string | null;
  address?: string | null;
  phone?: string | null;
  project?: { name: string; color: string } | null;
  href: string;
  overdue?: boolean;
  done?: boolean;
};

/** Booked visits by time, then overdue work, then the rest due today (by title). */
export function orderToday(items: TodayItem[]): TodayItem[] {
  const timed = items.filter((i) => i.start).sort((a, b) => a.start!.localeCompare(b.start!));
  const rest = items.filter((i) => !i.start);
  const late = rest.filter((i) => i.overdue).sort((a, b) => a.title.localeCompare(b.title));
  const due = rest.filter((i) => !i.overdue).sort((a, b) => a.title.localeCompare(b.title));
  return [...timed, ...late, ...due];
}

/** The next booked visit that hasn't finished yet (null when nothing else is booked today). */
export function upNext(items: TodayItem[], nowMs: number): TodayItem | null {
  return orderToday(items).find((i) => i.start && !i.done && Date.parse(i.end ?? i.start) > nowMs) ?? null;
}

export const mapsLink = (address: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
export const telLink = (phone: string) => `tel:${phone.replace(/[^\d+]/g, "")}`;

// ---------------------------------------------------------------------------
// Tickets: the same rules as the Aftersales list's views
// ---------------------------------------------------------------------------
export type TicketLite = {
  status: string;
  assigned_to: string | null;
  visit_at?: string | null;
  first_response_at: string | null;
  first_response_due?: string | null;
  resolve_due?: string | null;
  paused_since?: string | null;
};

const OPEN = ["new", "assigned", "in_progress", "waiting"];
const WORKING = ["new", "assigned", "in_progress"];
/** "Due soon": a response or fix due within this many hours (and not late yet). */
export const DUE_SOON_H = 4;

export const isOverdue = (t: TicketLite, nowMs: number) =>
  WORKING.includes(t.status) &&
  !t.paused_since &&
  ((!t.first_response_at && !!t.first_response_due && Date.parse(t.first_response_due) < nowMs) || (!!t.resolve_due && Date.parse(t.resolve_due) < nowMs));

export const isDueSoon = (t: TicketLite, nowMs: number) => {
  if (!WORKING.includes(t.status) || t.paused_since || isOverdue(t, nowMs)) return false;
  const next = !t.first_response_at && t.first_response_due ? t.first_response_due : t.resolve_due;
  return !!next && Date.parse(next) < nowMs + DUE_SOON_H * 3600000;
};

/** Someone has it, it's being worked on, and no visit is booked. */
export const isUnscheduled = (t: TicketLite) => WORKING.includes(t.status) && !!t.assigned_to && !t.visit_at;

export function ticketBuckets(rows: TicketLite[], nowMs: number) {
  const open = rows.filter((t) => OPEN.includes(t.status));
  return {
    open: open.length,
    unassigned: open.filter((t) => !t.assigned_to).length,
    unscheduled: open.filter(isUnscheduled).length,
    waiting: open.filter((t) => t.status === "waiting").length,
    overdue: open.filter((t) => isOverdue(t, nowMs)).length,
    dueSoon: open.filter((t) => isDueSoon(t, nowMs)).length,
  };
}

// ---------------------------------------------------------------------------
// Bookings: clashes and visits nobody is booked on
// ---------------------------------------------------------------------------
export type BookingLite = { id: string; starts_at: string; ends_at: string; people: string[]; status: string };

/** Bookings where the same technician is in two places at once. */
export function findClashes(bookings: BookingLite[]): { ids: Set<string>; firstDay: string | null } {
  const ids = new Set<string>();
  const live = bookings.filter((b) => b.status !== "cancelled");
  const byPerson = new Map<string, BookingLite[]>();
  for (const b of live) for (const p of b.people) byPerson.set(p, [...(byPerson.get(p) ?? []), b]);
  for (const list of byPerson.values()) {
    const sorted = [...list].sort((a, b) => a.starts_at.localeCompare(b.starts_at));
    let latest: BookingLite | null = null;
    for (const b of sorted) {
      if (latest && Date.parse(b.starts_at) < Date.parse(latest.ends_at)) {
        ids.add(b.id);
        ids.add(latest.id);
      }
      if (!latest || Date.parse(b.ends_at) > Date.parse(latest.ends_at)) latest = b;
    }
  }
  const first = live.filter((b) => ids.has(b.id)).sort((a, b) => a.starts_at.localeCompare(b.starts_at))[0];
  return { ids, firstDay: first ? maltaDate(first.starts_at) : null };
}

export const nobodyBooked = (bookings: BookingLite[]) => bookings.filter((b) => b.status === "booked" && b.people.length === 0);

// ---------------------------------------------------------------------------
// Crew: who is in, who isn't, who is somewhere else
// ---------------------------------------------------------------------------
export type PunchLite = { user_id: string; kind: "in" | "out"; at: string; project_id: string | null; project_place?: string | null };

export function crewState(people: { id: string }[], last: PunchLite[], onLeave: string[], nowMs: number) {
  const byUser = new Map(last.map((p) => [p.user_id, p]));
  const leave = new Set(onLeave);
  const today = maltaDate(nowMs);
  const open = (p?: PunchLite) => p?.kind === "in" && nowMs - Date.parse(p.at) < OPEN_SHIFT_LIMIT_H * 3600000;
  const inNow = people.filter((p) => open(byUser.get(p.id)));
  const forgot = people.filter((p) => byUser.get(p.id)?.kind === "in" && !open(byUser.get(p.id)));
  const outToday = people.filter((p) => byUser.get(p.id)?.kind === "out" && maltaDate(byUser.get(p.id)!.at) === today);
  const away = inNow.filter((p) => byUser.get(p.id)?.project_place === "away_from_project");
  const notIn = people.filter((p) => !inNow.includes(p) && !forgot.includes(p) && !outToday.includes(p) && !leave.has(p.id));
  return { inNow: inNow.length, forgot: forgot.length, away: away.length, notIn: notIn.length, onLeave: people.filter((p) => leave.has(p.id)).length };
}

// ---------------------------------------------------------------------------
// Rows that need someone: shown only when there is something to do
// ---------------------------------------------------------------------------
export type Tone = "bad" | "warn" | "info";
export type AttentionRow = { key: string; label: string; count: number; href: string; tone: Tone; detail?: string };

/** Only the rows with something in them, worst first (bad, then warn, then info), keeping order within a tone. */
export function actionable(rows: (AttentionRow | null | false | undefined)[]): AttentionRow[] {
  const rank: Record<Tone, number> = { bad: 0, warn: 1, info: 2 };
  return rows
    .filter((r): r is AttentionRow => !!r && r.count > 0)
    .map((r, i) => ({ r, i }))
    .sort((a, b) => rank[a.r.tone] - rank[b.r.tone] || a.i - b.i)
    .map(({ r }) => r);
}

/** People who haven't posted today's update, once each (someone on two projects is one person). */
export function notPosted<P extends { user_id: string; posted: boolean }>(rows: { people: P[]; project: { name: string } }[]) {
  const seen = new Map<string, P & { projects: string[] }>();
  for (const r of rows)
    for (const p of r.people) {
      if (p.posted) continue;
      const had = seen.get(p.user_id);
      if (had) had.projects.push(r.project.name);
      else seen.set(p.user_id, { ...p, projects: [r.project.name] });
    }
  // Posted on any project today counts as posted.
  const postedAnywhere = new Set(rows.flatMap((r) => r.people.filter((p) => p.posted).map((p) => p.user_id)));
  return [...seen.values()].filter((p) => !postedAnywhere.has(p.user_id));
}

// ---------------------------------------------------------------------------
// Shared with the lists Today links to, so a count and its list always agree
// ---------------------------------------------------------------------------
type Healthy = { health?: { level: "green" | "amber" | "red"; red: number } | null };
/** Projects whose health is amber or red, worst first (Today's rows and Projects → Need attention). */
export function needsAttention<P extends Healthy>(projects: P[]): P[] {
  return projects
    .filter((p) => p.health && p.health.level !== "green")
    .sort((a, b) => (a.health!.level === b.health!.level ? b.health!.red - a.health!.red : a.health!.level === "red" ? -1 : 1));
}

/** Today was shown from the browser's memory (Back/Forward) rather than just loaded: refresh before trusting its numbers. */
export const STALE_AFTER_MS = 15000;
export const isStale = (renderedAt: number, nowMs: number) => nowMs - renderedAt > STALE_AFTER_MS;

/**
 * A one- or two-line preview of a message: line breaks and runs of spaces become one space, and a message
 * saved cut short ends on a whole word with a single "…" (never "……" or half a word).
 */
export function previewText(body: string | null | undefined, savedLimit = 200): string {
  let t = hideCidPlaceholders(body ?? "").replace(/\s+/g, " ").trim();
  if (!t) return "";
  const cut = t.length >= savedLimit || /(\.\.\.|…)$/.test(t);
  t = t.replace(/(\.\.\.|…)+$/, "").trimEnd();
  if (cut && t.length >= savedLimit - 1) t = t.replace(/\s+\S*$/, "").replace(/[,;:.\-–—]+$/, "");
  return cut ? `${t}…` : t;
}

/** "Good morning / afternoon / evening" by the hour in Malta (not the server's or the browser's clock). */
export function maltaGreeting(nowMs: number) {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone: "Europe/Malta" }).format(new Date(nowMs)));
  return hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
}

/**
 * Which project Today's "+ Update" / "Photo" opens the Daily Update for: where I'm punched in, else the
 * project of the update I already posted today, else the one project my jobs today are on. Several
 * projects, or none: null (the form then uses the project last chosen on this phone).
 */
export function dailyUpdateProject(q: { punchedIn: string | null | undefined; postedToday: string | null | undefined; todayTaskProjects: (string | null | undefined)[] }): string | null {
  if (q.punchedIn) return q.punchedIn;
  if (q.postedToday) return q.postedToday;
  const set = new Set(q.todayTaskProjects.filter((x): x is string => !!x));
  return set.size === 1 ? [...set][0] : null;
}

/** The Daily Update link for Today (with the project when it's known; photo=1 for "Photo"). */
export function dailyUpdateHref(project: string | null, photo = false): string {
  const q = new URLSearchParams();
  if (project) q.set("project", project);
  if (photo) q.set("photo", "1");
  const s = q.toString();
  return s ? `/daily-update?${s}` : "/daily-update";
}
