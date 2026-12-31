import { CalendarRange, ChevronRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { DatabaseUpdateNotice } from "@/components/database-update-notice";
import { PageHeader } from "@/components/layout/page-header";
import { UserAvatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { loadEmployeePrivate, loadEmployees, loadTaPeople } from "@/lib/data/attendance";
import { requireModule } from "@/lib/modules";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Employees" };

/** Everyone with Time & Attendance and their employment details (managers, HR, administrators). */
export default async function EmployeesPage() {
  const { profile, level } = await requireModule("attendance", "viewer");
  const isHr = profile.role === "admin" || level === "viewer";
  const supabase = await createClient();
  let people, employees, priv;
  try {
    [people, employees, priv] = await Promise.all([loadTaPeople(supabase), loadEmployees(supabase), isHr ? loadEmployeePrivate(supabase) : Promise.resolve([])]);
  } catch {
    return <DatabaseUpdateNotice isAdmin={profile.role === "admin"} />;
  }
  const byId = new Map(employees.map((e) => [e.user_id, e]));
  const cost = new Map(priv.map((p) => [p.user_id, p.hourly_cost]));
  const missing = people.filter((p) => !byId.get(p.id)?.employee_no).length;

  return (
    <>
      <PageHeader
        title="Employees"
        description={`Everyone with Time & Attendance. ${isHr ? "Select a person to fill in or change their details." : "Only administrators and HR can change details."}`}
        actions={
          isHr ? (
            <Button variant="outline" asChild>
              <Link href="/attendance/employees/balances">
                <CalendarRange aria-hidden /> Leave balances
              </Link>
            </Button>
          ) : undefined
        }
      />
      {missing > 0 && isHr && (
        <p className="mb-4 rounded-lg bg-warning/15 px-3 py-2 text-sm">
          {missing} {missing === 1 ? "person has" : "people have"} no employee number yet.
        </p>
      )}
      <Card>
        <CardContent className="p-0">
          <ul className="divide-y">
            {people.map((p) => {
              const e = byId.get(p.id);
              return (
                <li key={p.id}>
                  <Link href={`/attendance/employees/${p.id}`} className="flex min-h-16 items-center gap-3 p-3 hover:bg-accent">
                    <UserAvatar person={p} src={p.avatar_src} size={40} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">
                        {p.name}
                        {e?.employee_no && <span className="font-normal text-muted-foreground"> · {e.employee_no}</span>}
                      </span>
                      <span className="block truncate text-sm text-muted-foreground">
                        {e ? [e.position, `${e.daily_hours} h/day`, `${e.annual_leave_hours} h leave`].filter(Boolean).join(" · ") : "Details not filled in yet"}
                      </span>
                    </span>
                    {isHr && cost.get(p.id) != null && <span className="shrink-0 text-sm tabular-nums text-muted-foreground">€{Number(cost.get(p.id)).toFixed(2)}/h</span>}
                    <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  </Link>
                </li>
              );
            })}
          </ul>
        </CardContent>
      </Card>
      <p className="mt-4 text-sm text-muted-foreground">To add someone, give them Time &amp; Attendance in Admin → Modules.</p>
    </>
  );
}
