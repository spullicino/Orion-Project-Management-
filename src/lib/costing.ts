/**
 * Time & Attendance stage 4: overtime, cost per project, employee summary and
 * missing punch days for a period. Pure (used on the server and in tests).
 *
 * Hours for a day come from the approved day (Daily hours) when there is one,
 * otherwise from the punches (drafted the same way, and marked "not approved").
 */
import { maltaDate, type Punch } from "@/lib/attendance";
import { draftLines, lineMinutes, punchesComplete, type DayLine, type SavedDay } from "@/lib/day-plan";

export type OtRules = { ot_after_daily_hours: number; ot_saturday: boolean; ot_sunday: boolean; ot_public_holidays: boolean };
export type Schedule = { daily_hours: number; work_days: number[]; ot_multiplier: number };
export type LeaveDay = { user_id: string; day: string; hours: number; type_id: string };

export type CostingInput = {
  from: string;
  to: string;
  today: string;
  nowMs: number;
  people: { id: string; name: string }[];
  schedules: Record<string, Schedule>;
  /** Hourly cost per person — only for administrators and HR (otherwise empty: no costs shown). */
  rates: Record<string, number | null>;
  rules: OtRules;
  holidays: Set<string>;
  punches: Punch[];
  days: SavedDay[];
  leave: LeaveDay[];
  leaveTypes: Record<string, { name: string; paid: boolean }>;
  projects: Record<string, { name: string; budget_hours: number | null }>;
  tickets: Record<string, string>;
};

export type WorkKey = { kind: "project" | "ticket" | "other"; id: string | null };
export type ProjectRow = { key: string; kind: WorkKey["kind"]; id: string | null; name: string; normalMin: number; otMin: number; cost: number | null; budgetHours: number | null };
export type EmployeeRow = {
  id: string;
  name: string;
  daysWorked: number;
  normalMin: number;
  otMin: number;
  cost: number | null;
  leave: Record<string, number>; // type name → hours
  absentDays: number;
  missingDays: string[];
  unapprovedDays: number;
};
export type DayResult = { user_id: string; day: string; approved: boolean; status: "working" | "absent" | "holiday" | "none"; normalMin: number; otMin: number; cost: number | null };

const DEFAULT_SCHEDULE: Schedule = { daily_hours: 8, work_days: [1, 2, 3, 4, 5], ot_multiplier: 1.5 };
const iso = (d: string) => ((new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
export function eachDay(from: string, to: string): string[] {
  const out: string[] = [];
  const d = new Date(`${from}T12:00:00Z`);
  for (let i = 0; i < 400; i++) {
    const s = d.toISOString().slice(0, 10);
    if (s > to) break;
    out.push(s);
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

/** Whether all hours on this day are overtime (weekend / public holiday rules). */
export function allOvertime(day: string, rules: OtRules, holidays: Set<string>) {
  const w = iso(day);
  return (w === 6 && rules.ot_saturday) || (w === 7 && rules.ot_sunday) || (holidays.has(day) && rules.ot_public_holidays);
}

/** Splits a day's lines (in order) into normal and overtime minutes: normal hours fill up first. */
export function splitOvertime(minutes: number[], day: string, rules: OtRules, holidays: Set<string>): { normal: number; ot: number }[] {
  if (allOvertime(day, rules, holidays)) return minutes.map((m) => ({ normal: 0, ot: m }));
  let left = Math.round(rules.ot_after_daily_hours * 60);
  return minutes.map((m) => {
    const normal = Math.min(m, Math.max(0, left));
    left -= normal;
    return { normal, ot: m - normal };
  });
}

const keyOf = (l: Pick<DayLine, "kind" | "project_id" | "ticket_id">) => (l.kind === "project" ? `p:${l.project_id}` : l.kind === "ticket" ? `t:${l.ticket_id}` : "other");

export function computeCosting(input: CostingInput) {
  const { from, to, today, nowMs, rules, holidays } = input;
  const showCost = Object.keys(input.rates).length > 0;
  const savedBy = new Map(input.days.map((d) => [`${d.user_id}|${d.day}`, d]));
  const punchesBy = new Map<string, Punch[]>();
  for (const p of input.punches) punchesBy.set(p.user_id, [...(punchesBy.get(p.user_id) ?? []), p]);
  const leaveBy = new Map<string, LeaveDay[]>();
  for (const l of input.leave) leaveBy.set(`${l.user_id}|${l.day}`, [...(leaveBy.get(`${l.user_id}|${l.day}`) ?? []), l]);

  const projects = new Map<string, ProjectRow>();
  const employees: EmployeeRow[] = [];
  const dayResults: DayResult[] = [];

  for (const person of input.people) {
    const sched = input.schedules[person.id] ?? DEFAULT_SCHEDULE;
    const rate = input.rates[person.id] ?? null;
    const row: EmployeeRow = { id: person.id, name: person.name, daysWorked: 0, normalMin: 0, otMin: 0, cost: showCost ? 0 : null, leave: {}, absentDays: 0, missingDays: [], unapprovedDays: 0 };
    const mine = punchesBy.get(person.id) ?? [];

    for (const day of eachDay(from, to)) {
      if (day > today) break;
      const saved = savedBy.get(`${person.id}|${day}`);
      const leaves = leaveBy.get(`${person.id}|${day}`) ?? [];
      for (const l of leaves) {
        const name = input.leaveTypes[l.type_id]?.name ?? "Leave";
        row.leave[name] = (row.leave[name] ?? 0) + l.hours;
      }
      const leaveHours = leaves.reduce((n, l) => n + l.hours, 0);

      let lines: (Pick<DayLine, "kind" | "project_id" | "ticket_id" | "label"> & { minutes: number })[] = [];
      let status: DayResult["status"] = "none";
      let approved = false;
      if (saved?.approved_at) {
        approved = true;
        status = saved.status;
        if (saved.status === "working") lines = saved.lines;
        if (saved.status === "absent") row.absentDays++;
      } else {
        const draft = draftLines(mine, day, nowMs).map((l) => ({ ...l, minutes: Math.max(0, lineMinutes(l)) }));
        if (draft.length) {
          lines = draft;
          status = "working";
          row.unapprovedDays++;
        }
        // Missing: a past working day with no complete punches, no approved day and not (fully) on leave.
        const scheduled = sched.work_days.includes(iso(day)) && !holidays.has(day);
        const complete = punchesComplete(mine, day, nowMs);
        if (scheduled && day < today && !complete && leaveHours < sched.daily_hours) row.missingDays.push(day);
      }

      const split = splitOvertime(
        lines.map((l) => l.minutes),
        day,
        rules,
        holidays,
      );
      let dayNormal = 0;
      let dayOt = 0;
      let dayCost = 0;
      lines.forEach((l, i) => {
        const { normal, ot } = split[i];
        dayNormal += normal;
        dayOt += ot;
        const cost = rate != null ? (normal / 60) * rate + (ot / 60) * rate * sched.ot_multiplier : 0;
        dayCost += cost;
        const key = keyOf(l);
        const p =
          projects.get(key) ??
          ({
            key,
            kind: l.kind,
            id: l.kind === "project" ? l.project_id : l.kind === "ticket" ? l.ticket_id : null,
            name:
              l.kind === "project"
                ? (input.projects[l.project_id ?? ""]?.name ?? "Project")
                : l.kind === "ticket"
                  ? (input.tickets[l.ticket_id ?? ""] ?? "Aftersales ticket")
                  : "Other jobs (office, call-outs…)",
            normalMin: 0,
            otMin: 0,
            cost: showCost ? 0 : null,
            budgetHours: l.kind === "project" ? (input.projects[l.project_id ?? ""]?.budget_hours ?? null) : null,
          } satisfies ProjectRow);
        p.normalMin += normal;
        p.otMin += ot;
        if (p.cost != null) p.cost += cost;
        projects.set(key, p);
      });
      if (dayNormal + dayOt > 0) row.daysWorked++;
      row.normalMin += dayNormal;
      row.otMin += dayOt;
      if (row.cost != null) row.cost += dayCost;
      dayResults.push({ user_id: person.id, day, approved, status, normalMin: dayNormal, otMin: dayOt, cost: showCost ? dayCost : null });
    }
    employees.push(row);
  }

  const projectRows = [...projects.values()].sort((a, b) => (a.kind === "other" ? 1 : b.kind === "other" ? -1 : 0) || a.name.localeCompare(b.name));
  return { employees, projects: projectRows, days: dayResults, showCost };
}

export const euro = (n: number) => new Intl.NumberFormat("en-MT", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(n);
export const hours1 = (min: number) => Math.round((min / 60) * 10) / 10;

/** Monday-first month bounds: "2026-11" → ["2026-11-01", "2026-11-30"]. */
export function monthBounds(month: string): [string, string] {
  const [y, m] = month.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  return [`${month}-01`, last];
}

/** Today's Malta date, for callers that only have a timestamp. */
export const todayOf = (nowMs: number) => maltaDate(nowMs);
