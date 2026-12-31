import type { Metadata } from "next";
import { TimesheetView } from "@/components/attendance/timesheet-view";
import { DatabaseUpdateNotice } from "@/components/database-update-notice";
import { PageHeader } from "@/components/layout/page-header";
import { addDaysISO, dayRows, isoToMaltaLocal, maltaDate, pairShifts, weekStart } from "@/lib/attendance";
import { loadDays, loadPunches, loadTaPeople } from "@/lib/data/attendance";
import { listProjects } from "@/lib/data/projects";
import { requireModule } from "@/lib/modules";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Timesheets" };
const nowMs = () => Date.now();
const isDate = (s?: string) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);

/** Managers: hours per person per day for a period; corrections and Excel. */
export default async function TimesheetsPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; person?: string }> }) {
  const { profile, level } = await requireModule("attendance", "viewer");
  const sp = await searchParams;
  const now = nowMs();
  const today = maltaDate(now);
  const monday = weekStart(today);
  const monthStart = `${today.slice(0, 8)}01`;
  const lastMonthEnd = addDaysISO(monthStart, -1);
  const presets = [
    { label: "This week", from: monday, to: today },
    { label: "Last week", from: addDaysISO(monday, -7), to: addDaysISO(monday, -1) },
    { label: "This month", from: monthStart, to: today },
    { label: "Last month", from: `${lastMonthEnd.slice(0, 8)}01`, to: lastMonthEnd },
  ];
  let from = isDate(sp.from) ? sp.from! : monday;
  let to = isDate(sp.to) ? sp.to! : today;
  if (from > to) [from, to] = [to, from];
  // At most about three months at once.
  if (addDaysISO(from, 100) < to) from = addDaysISO(to, -100);

  const supabase = await createClient();
  let people, punches;
  try {
    [people, punches] = await Promise.all([loadTaPeople(supabase), loadPunches(supabase, from, to, sp.person || null)]);
  } catch {
    return <DatabaseUpdateNotice isAdmin={profile.role === "admin"} />;
  }
  const rows = dayRows(pairShifts(punches, now)).filter((r) => r.date >= from && r.date <= to);
  const [projects, days] = await Promise.all([listProjects().catch(() => []), loadDays(supabase, from, to, sp.person || null)]);

  return (
    <>
      <PageHeader title="Timesheets" description={level === "manager" ? "Hours per person per day. Select a day to see each punch, correct it or add one that was missed." : "Hours per person per day. Select a day to see each punch. View only — a Time & Attendance manager can correct punches."} />
      <TimesheetView
        rows={rows}
        people={people.map((p) => ({ id: p.id, name: p.name }))}
        from={from}
        to={to}
        person={people.some((p) => p.id === sp.person) ? sp.person! : ""}
        presets={presets}
        nowLocal={isoToMaltaLocal(new Date(now).toISOString())}
        canEdit={level === "manager"}
        projectNames={Object.fromEntries(projects.map((p) => [p.id, p.name]))}
        approved={days.filter((d) => d.approved_at).map((d) => `${d.user_id}|${d.day}`)}
      />
    </>
  );
}
