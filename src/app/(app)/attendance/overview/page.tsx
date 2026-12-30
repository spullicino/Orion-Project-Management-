import { ArrowRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ProjectTable } from "@/components/attendance/report-tables";
import { DatabaseUpdateNotice } from "@/components/database-update-notice";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { addDaysISO, hm, maltaDate, OPEN_SHIFT_LIMIT_H } from "@/lib/attendance";
import { euro, monthBounds } from "@/lib/costing";
import { loadCosting, loadDays, loadLastPunches, loadOnLeave, loadPunchFixes } from "@/lib/data/attendance";
import { requireModule } from "@/lib/modules";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Attendance overview" };
const nowMs = () => Date.now();

function Tile({ label, value, href, tone }: { label: string; value: string | number; href: string; tone?: "warn" | "bad" }) {
  return (
    <Link href={href} className="group">
      <Card className="h-full transition-colors group-hover:border-primary">
        <CardContent className="grid gap-1 p-4">
          <span className="text-sm text-muted-foreground">{label}</span>
          <span className={cn("text-2xl font-bold tabular-nums", tone === "warn" && "text-amber-700 dark:text-amber-300", tone === "bad" && "text-destructive")}>{value}</span>
        </CardContent>
      </Card>
    </Link>
  );
}

/** Managers and HR: today at a glance, things waiting, and this month's hours (and cost) per project. */
export default async function AttendanceOverviewPage() {
  const { profile, level } = await requireModule("attendance", "viewer");
  const withCost = profile.role === "admin" || level === "viewer";
  const now = nowMs();
  const today = maltaDate(now);
  const yesterday = addDaysISO(today, -1);
  const [from, to] = monthBounds(today.slice(0, 7));
  const supabase = await createClient();
  let c, last, onLeave, fixes, yDays;
  try {
    [c, last, onLeave, fixes, yDays] = await Promise.all([
      loadCosting(supabase, from, to, { today, nowMs: now, withCost }),
      loadLastPunches(supabase),
      loadOnLeave(supabase, today),
      loadPunchFixes(supabase, { pendingOnly: true }),
      loadDays(supabase, yesterday, yesterday),
    ]);
  } catch {
    return <DatabaseUpdateNotice isAdmin={profile.role === "admin"} />;
  }
  const { count: pendingLeave } = await supabase.from("ta_leave_requests").select("id", { count: "exact", head: true }).eq("status", "pending");
  const inNow = last.filter((p) => p.kind === "in" && now - Date.parse(p.at) < OPEN_SHIFT_LIMIT_H * 3600000).length;
  const forgot = last.filter((p) => p.kind === "in" && now - Date.parse(p.at) >= OPEN_SHIFT_LIMIT_H * 3600000).length;
  const yWorked = c.days.filter((d) => d.day === yesterday && d.status === "working");
  const yApproved = new Set(yDays.map((d) => d.user_id));
  const yToApprove = yWorked.filter((d) => !yApproved.has(d.user_id)).length;
  const missing = c.employees.reduce((n, e) => n + e.missingDays.length, 0);
  const totals = c.employees.reduce((a, e) => ({ n: a.n + e.normalMin, o: a.o + e.otMin, c: a.c + (e.cost ?? 0) }), { n: 0, o: 0, c: 0 });

  return (
    <>
      <PageHeader title="Attendance overview" description="Today at a glance, what's waiting for you, and this month's hours per project." />
      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Tile label="In now" value={inNow} href="/attendance/team" />
        <Tile label="On leave today" value={onLeave.length} href="/attendance/leave/calendar" />
        <Tile label="Leave to approve" value={pendingLeave ?? 0} href="/attendance/leave" tone={pendingLeave ? "warn" : undefined} />
        <Tile label="Corrections asked" value={fixes.length} href="/attendance/days" tone={fixes.length ? "warn" : undefined} />
        <Tile label="Yesterday to approve" value={yToApprove} href={`/attendance/days?date=${yesterday}`} tone={yToApprove ? "warn" : undefined} />
        <Tile label="Forgot to punch out" value={forgot} href="/attendance/team" tone={forgot ? "bad" : undefined} />
      </div>

      <section className="mb-6">
        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-semibold">This month</h2>
          <Link href="/attendance/reports" className="inline-flex h-11 items-center gap-1 text-sm text-primary hover:underline">
            Full report, Excel &amp; PDF <ArrowRight className="size-4" aria-hidden />
          </Link>
        </div>
        <div className="mb-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Tile label="Normal hours" value={hm(totals.n)} href="/attendance/reports" />
          <Tile label="Overtime" value={hm(totals.o)} href="/attendance/reports" />
          {withCost && <Tile label="Labour cost" value={euro(totals.c)} href="/attendance/reports" />}
          <Tile label="Missing punch days" value={missing} href="/attendance/reports" tone={missing ? "bad" : undefined} />
        </div>
        <ProjectTable rows={c.projects} toDate={c.toDate} showCost={c.showCost} />
      </section>
    </>
  );
}
