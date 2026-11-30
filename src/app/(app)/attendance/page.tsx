import type { Metadata } from "next";
import { DayRows } from "@/components/attendance/day-rows";
import { PunchPanel } from "@/components/attendance/punch-panel";
import { DatabaseUpdateNotice } from "@/components/database-update-notice";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { addDaysISO, dayRows, hm, maltaDate, pairShifts, weekStart } from "@/lib/attendance";
import { loadDays, loadPunches, loadPunchFixes, myLastPunch } from "@/lib/data/attendance";
import { AskForFix } from "@/components/attendance/punch-fixes";
import { isoToMaltaLocal } from "@/lib/attendance";
import { getPostableProjects } from "@/lib/data/diary";
import { requireModule } from "@/lib/modules";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Time & Attendance" };
const nowMs = () => Date.now();

/** Punch in / out, and my own hours (this week and last week). */
export default async function AttendancePage() {
  const { profile } = await requireModule("attendance");
  const supabase = await createClient();
  const now = nowMs();
  const today = maltaDate(now);
  const from = addDaysISO(weekStart(today), -7);

  let punches, last;
  try {
    [punches, last] = await Promise.all([loadPunches(supabase, from, today, profile.id), myLastPunch(supabase, profile.id)]);
  } catch {
    return (
      <>
        <PageHeader title="Time & Attendance" />
        <DatabaseUpdateNotice isAdmin={profile.role === "admin"} />
      </>
    );
  }
  const [projects, { data: auth }, days, fixes] = await Promise.all([
    getPostableProjects().catch(() => []),
    supabase.auth.getUser(),
    loadDays(supabase, from, today, profile.id),
    loadPunchFixes(supabase, { user: profile.id }),
  ]);
  const approved = days.filter((d) => d.approved_at).map((d) => `${d.user_id}|${d.day}`);
  const rows = dayRows(pairShifts(punches, now)).filter((r) => r.date >= from && r.date <= today);
  const thisWeek = rows.filter((r) => r.date >= weekStart(today));
  const lastWeek = rows.filter((r) => r.date < weekStart(today));
  const total = (rs: typeof rows) => rs.reduce((n, r) => n + r.workedMin, 0);
  const projectNames = Object.fromEntries(projects.map((p) => [p.id, p.name]));

  return (
    <>
      <PageHeader title="Time & Attendance" description="Punch in when you start and out when you finish (and for breaks)." />
      <Card className="mb-6">
        <CardContent className="p-5">
          <PunchPanel
            userId={profile.id}
            last={last}
            nowMs={now}
            noticeSeen={!!auth.user?.user_metadata?.attendance_notice_at}
            projects={projects.map((p) => ({ id: p.id, name: p.name }))}
          />
        </CardContent>
      </Card>

      <section className="mb-6">
        <h2 className="mb-3 flex items-baseline justify-between text-lg font-semibold">
          This week <span className="text-base font-medium tabular-nums text-muted-foreground">{hm(total(thisWeek))}</span>
        </h2>
        <DayRows rows={thisWeek} empty="No punches yet this week." projectNames={projectNames} approved={approved} />
      </section>
      {lastWeek.length > 0 && (
        <section>
          <h2 className="mb-3 flex items-baseline justify-between text-lg font-semibold">
            Last week <span className="text-base font-medium tabular-nums text-muted-foreground">{hm(total(lastWeek))}</span>
          </h2>
          <DayRows rows={lastWeek} projectNames={projectNames} approved={approved} />
        </section>
      )}
      <div className="mt-6">
        <AskForFix requests={fixes} nowLocal={isoToMaltaLocal(new Date(now).toISOString())} />
      </div>
    </>
  );
}
