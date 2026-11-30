import type { Metadata } from "next";
import { DaysList, type DayRowView } from "@/components/attendance/days-list";
import { FixRequests } from "@/components/attendance/punch-fixes";
import { DatabaseUpdateNotice } from "@/components/database-update-notice";
import { PageHeader } from "@/components/layout/page-header";
import { addDaysISO, maltaDate, pairShifts } from "@/lib/attendance";
import { dayLabel } from "@/lib/calendar";
import { loadDays, loadEmployees, loadOnLeave, loadPunches, loadPunchFixes, loadTaPeople } from "@/lib/data/attendance";
import { draftLines, punchesComplete } from "@/lib/day-plan";
import { requireModule } from "@/lib/modules";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Daily hours" };
const nowMs = () => Date.now();

/** Managers and HR: each day, everyone's hours per project — drafted from punches, then approved. */
export default async function DaysPage({ searchParams }: { searchParams: Promise<{ date?: string; fix?: string }> }) {
  const sp = await searchParams;
  const { profile, level } = await requireModule("attendance", "viewer");
  const now = nowMs();
  const today = maltaDate(now);
  const date = sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) && sp.date <= today ? sp.date : today;
  const supabase = await createClient();
  let people, punches, days, employees, onLeave, fixes;
  try {
    [people, punches, days, employees, onLeave, fixes] = await Promise.all([
      loadTaPeople(supabase),
      loadPunches(supabase, date, date),
      loadDays(supabase, date, date),
      loadEmployees(supabase),
      loadOnLeave(supabase, date),
      loadPunchFixes(supabase, { pendingOnly: true }),
    ]);
  } catch {
    return <DatabaseUpdateNotice isAdmin={profile.role === "admin"} />;
  }
  const iso = ((new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
  const works = new Map(employees.map((e) => [e.user_id, e.work_days]));
  const saved = new Map(days.map((d) => [d.user_id, d]));
  const leave = new Map(onLeave.map((l) => [l.user_id, `${l.type_name} (${l.hours} h)`]));
  const rows: DayRowView[] = people
    .map((u) => {
      const mine = punches.filter((p) => p.user_id === u.id);
      const shifts = pairShifts(mine, now).filter((s) => maltaDate((s.in ?? s.out)!.at) === date);
      const d = saved.get(u.id);
      return {
        user: u,
        punchedMin: shifts.reduce((n, s) => n + (s.minutes ?? 0), 0),
        approvedMin: d ? d.lines.reduce((n, l) => n + l.minutes, 0) : null,
        approved: !!d?.approved_at,
        status: d?.status ?? null,
        complete: punchesComplete(mine, date, now),
        hasPunches: shifts.length > 0,
        leave: leave.get(u.id) ?? null,
        draft: draftLines(mine, date, now),
      };
    })
    // People who don't normally work that day only show if they punched or have something saved.
    .filter((r) => (works.get(r.user.id) ?? [1, 2, 3, 4, 5]).includes(iso) || r.hasPunches || r.approved || r.leave);
  const names = Object.fromEntries(people.map((p) => [p.id, p.name]));

  return (
    <>
      <PageHeader title="Daily hours" description="Each person's hours split by project, ticket or job — drafted from their punches. Check and approve them." />
      <FixRequests requests={fixes} names={names} canDecide={level === "manager"} highlight={sp.fix ?? null} />
      <DaysList
        date={date}
        today={today}
        label={`${date === today ? "Today · " : ""}${dayLabel(date)}`}
        prev={addDaysISO(date, -1)}
        next={addDaysISO(date, 1)}
        rows={rows}
        canApprove={level === "manager"}
      />
    </>
  );
}
