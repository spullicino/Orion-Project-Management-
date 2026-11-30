/** Time & Attendance stage 3: a day's hours split into lines (projects, tickets, other jobs). Pure. */
import { maltaDate, maltaTime, pairShifts, type Punch } from "@/lib/attendance";

export type DayLineKind = "project" | "ticket" | "other";
export type DayLine = {
  kind: DayLineKind;
  project_id: string | null;
  ticket_id: string | null;
  label: string | null;
  start: string; // HH:MM
  end: string; // HH:MM
  break_min: number;
};
export type DayStatus = "working" | "absent" | "holiday";
export type SavedDay = { user_id: string; day: string; status: DayStatus; note: string | null; approved_by: string | null; approved_at: string | null; lines: (DayLine & { minutes: number })[] };

const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};
/** Worked minutes of a line (finish before start = past midnight). */
export function lineMinutes(l: Pick<DayLine, "start" | "end" | "break_min">) {
  if (!/^\d{2}:\d{2}/.test(l.start) || !/^\d{2}:\d{2}/.test(l.end)) return 0;
  return ((toMin(l.end) - toMin(l.start) + 1440) % 1440) - (l.break_min || 0);
}

/**
 * Draft lines from one person's punches on one (Malta) day: each run of shifts on the
 * same project becomes one line, with the gaps between them as the break.
 */
export function draftLines(punches: Punch[], day: string, nowMs: number): DayLine[] {
  const shifts = pairShifts(punches, nowMs).filter((s) => s.in && s.out && maltaDate(s.in.at) === day);
  shifts.sort((a, b) => a.in!.at.localeCompare(b.in!.at));
  const lines: (DayLine & { lastOut: string })[] = [];
  for (const s of shifts) {
    const project = s.in!.project_id ?? null;
    const prev = lines.at(-1);
    if (prev && prev.project_id === project) {
      prev.break_min += Math.max(0, Math.round((Date.parse(s.in!.at) - Date.parse(prev.lastOut)) / 60000));
      prev.end = maltaTime(s.out!.at);
      prev.lastOut = s.out!.at;
    } else {
      lines.push({
        kind: project ? "project" : "other",
        project_id: project,
        ticket_id: null,
        label: project ? null : "Office / general work",
        start: maltaTime(s.in!.at),
        end: maltaTime(s.out!.at),
        break_min: 0,
        lastOut: s.out!.at,
      });
    }
  }
  return lines.map((l) => ({ kind: l.kind, project_id: l.project_id, ticket_id: l.ticket_id, label: l.label, start: l.start, end: l.end, break_min: l.break_min }));
}

/** Whether a day's punches are complete enough to approve as drafted (pairs only, none still open). */
export function punchesComplete(punches: Punch[], day: string, nowMs: number) {
  const shifts = pairShifts(punches, nowMs).filter((s) => maltaDate((s.in ?? s.out)!.at) === day);
  return shifts.length > 0 && shifts.every((s) => s.in && s.out);
}
