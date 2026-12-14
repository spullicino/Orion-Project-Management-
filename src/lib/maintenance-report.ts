/** Monthly maintenance report: what was done (on time or late) and what is still open. */
import { daysBetween, MAINT_KIND, type MaintKind } from "@/lib/maintenance";

export type MaintDoneLine = {
  id: string;
  plan_id: string;
  title: string;
  kind: MaintKind;
  customer: string;
  site: string | null;
  done_on: string;
  due_was: string | null;
  done_by: string | null;
  done_by_id: string | null;
  ticket_number: number | null;
  equipment_count: number;
  notes: string | null;
};
export type MaintOpenLine = { plan_id: string; title: string; kind: MaintKind; customer: string; site: string | null; due: string; assigned: string | null; assigned_id: string | null };
/** `undated`: active plans still waiting for the client to confirm a date (database update 0062). */
export type MaintReportData = { done: MaintDoneLine[]; open: MaintOpenLine[]; undated?: number };

/** Days late (0 when on time or with no due date). */
export const daysLate = (l: Pick<MaintDoneLine, "done_on" | "due_was">) => (l.due_was ? Math.max(0, daysBetween(l.due_was, l.done_on)) : 0);

export type MaintPersonLine = { name: string; done: number; late: number; open: number };

export function summarise(data: MaintReportData) {
  const late = data.done.filter((l) => daysLate(l) > 0).length;
  const people = new Map<string, MaintPersonLine>();
  const line = (name: string | null) => {
    const key = name ?? "Not given to anyone";
    if (!people.has(key)) people.set(key, { name: key, done: 0, late: 0, open: 0 });
    return people.get(key)!;
  };
  for (const d of data.done) {
    const p = line(d.done_by);
    p.done++;
    if (daysLate(d) > 0) p.late++;
  }
  for (const o of data.open) line(o.assigned).open++;
  const byKind = (Object.keys(MAINT_KIND) as MaintKind[]).map((k) => ({ kind: k, done: data.done.filter((d) => d.kind === k).length, open: data.open.filter((o) => o.kind === k).length }));
  return {
    done: data.done.length,
    onTime: data.done.length - late,
    late,
    open: data.open.length,
    people: [...people.values()].sort((a, b) => b.done + b.open - (a.done + a.open) || a.name.localeCompare(b.name)),
    byKind,
  };
}

const cell = (v: string | number | null) => {
  const s = v == null ? "" : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** Spreadsheet (CSV) for Excel: the work done, then what is still open. */
export function maintReportCsv(data: MaintReportData) {
  const rows: (string | number | null)[][] = [
    ["Done on", "Plan", "Type", "Customer", "Site", "Was due", "Days late", "Done by", "Job", "Items serviced", "Notes"],
    ...data.done.map((d) => [d.done_on, d.title, MAINT_KIND[d.kind].label, d.customer, d.site, d.due_was, daysLate(d), d.done_by, d.ticket_number ? `OGT-${d.ticket_number}` : null, d.equipment_count || null, d.notes]),
    [],
    ["Still open", "Plan", "Type", "Customer", "Site", "Due", "", "Given to"],
    ...data.open.map((o) => ["", o.title, MAINT_KIND[o.kind].label, o.customer, o.site, o.due, "", o.assigned]),
  ];
  return rows.map((r) => r.map(cell).join(",")).join("\r\n");
}
