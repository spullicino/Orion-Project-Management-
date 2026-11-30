import { ChevronLeft, ChevronRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ReportActions } from "@/components/attendance/report-actions";
import { EmployeeTable, ProjectTable } from "@/components/attendance/report-tables";
import { DatabaseUpdateNotice } from "@/components/database-update-notice";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { maltaDate } from "@/lib/attendance";
import { monthBounds } from "@/lib/costing";
import { loadCosting } from "@/lib/data/attendance";
import { requireModule } from "@/lib/modules";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Attendance reports" };
const nowMs = () => Date.now();
const monthFmt = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
const shift = (m: string, n: number) => {
  const d = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1 + n, 1));
  return d.toISOString().slice(0, 7);
};

/** Monthly: project costing, employee summary, missing punch days — Excel and PDF. */
export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const sp = await searchParams;
  const { profile, level } = await requireModule("attendance", "viewer");
  const withCost = profile.role === "admin" || level === "viewer";
  const now = nowMs();
  const today = maltaDate(now);
  const month = sp.month && /^\d{4}-\d{2}$/.test(sp.month) && sp.month <= today.slice(0, 7) ? sp.month : today.slice(0, 7);
  const [from, to] = monthBounds(month);
  const supabase = await createClient();
  let c;
  try {
    c = await loadCosting(supabase, from, to, { today, nowMs: now, withCost });
  } catch {
    return <DatabaseUpdateNotice isAdmin={profile.role === "admin"} />;
  }
  const label = monthFmt.format(new Date(`${from}T12:00:00Z`));
  const missing = c.employees.flatMap((e) => e.missingDays.map((d) => ({ name: e.name, day: d })));
  const dayFmt = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

  return (
    <>
      <style>{"@media print { aside, header, nav, [data-sonner-toaster] { display: none !important } main { padding: 0 !important; max-width: none !important } .print-break { break-before: page } }"}</style>
      <PageHeader title={`Attendance report · ${label}`} description={`Hours from approved days; days not approved yet use the punches. ${withCost ? "Costs use each person's hourly cost and overtime rate." : ""}`} />
      <div className="mb-5 flex flex-wrap items-center gap-2 print:hidden">
        <Button asChild variant="outline" size="icon" aria-label="Previous month">
          <Link href={`/attendance/reports?month=${shift(month, -1)}`}>
            <ChevronLeft />
          </Link>
        </Button>
        <span className="min-w-36 text-center font-semibold">{label}</span>
        <Button asChild variant="outline" size="icon" aria-label="Next month" className={month >= today.slice(0, 7) ? "pointer-events-none opacity-40" : ""}>
          <Link href={`/attendance/reports?month=${shift(month, 1)}`}>
            <ChevronRight />
          </Link>
        </Button>
        <span className="flex-1" />
        <ReportActions
          data={{
            month,
            label,
            projects: c.projects,
            employees: c.employees,
            days: c.days,
            toDate: c.toDate,
            leaveTypes: c.leaveTypeNames,
            names: Object.fromEntries(c.people.map((p) => [p.id, p.name])),
            showCost: c.showCost,
          }}
        />
      </div>
      {c.missingCostFor.length > 0 && (
        <p className="mb-4 rounded-lg bg-warning/15 px-3 py-2 text-sm print:hidden">
          No hourly cost set for {c.missingCostFor.slice(0, 5).join(", ")}
          {c.missingCostFor.length > 5 ? ` and ${c.missingCostFor.length - 5} more` : ""} — their cost counts as €0. Set it in Employees.
        </p>
      )}
      <section className="mb-8">
        <h2 className="mb-2 text-lg font-semibold">Projects</h2>
        <ProjectTable rows={c.projects} toDate={c.toDate} showCost={c.showCost} />
      </section>
      <section className="print-break mb-8">
        <h2 className="mb-2 text-lg font-semibold">Employees</h2>
        <EmployeeTable rows={c.employees} leaveTypes={c.leaveTypeNames} showCost={c.showCost} />
      </section>
      <section className="mb-8">
        <h2 className="mb-2 text-lg font-semibold">Missing punches ({missing.length})</h2>
        <p className="mb-2 text-sm text-muted-foreground">Past working days with no complete punches, no approved day and no leave. Weekends and public holidays aren&apos;t counted.</p>
        {missing.length ? (
          <ul className="grid gap-1 text-sm sm:grid-cols-2">
            {missing.map((m) => (
              <li key={m.name + m.day} className="flex justify-between rounded-lg border bg-card px-3 py-2">
                <span>{m.name}</span>
                <span className="text-muted-foreground">{dayFmt.format(new Date(`${m.day}T12:00:00Z`))}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="rounded-xl border border-dashed p-6 text-center text-muted-foreground">None. 👍</p>
        )}
      </section>
    </>
  );
}
