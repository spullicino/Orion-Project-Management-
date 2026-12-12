import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { EmployeeForm } from "@/components/attendance/employee-form";
import { DatabaseUpdateNotice } from "@/components/database-update-notice";
import { PageHeader } from "@/components/layout/page-header";
import { UserAvatar } from "@/components/ui/avatar";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { AddLeaveButton, PersonLeaveList } from "@/components/attendance/leave-view";
import { addDaysISO } from "@/lib/attendance";
import {
  EMPLOYEE_DEFAULTS,
  loadEmployeePrivate,
  loadEmployees,
  loadHolidays,
  loadLeaveAdjustments,
  loadLeaveBalance,
  loadLeaveRequests,
  loadLeaveTypes,
  loadTaPeople,
} from "@/lib/data/attendance";
import { LeaveAdjustCard } from "@/components/attendance/leave-adjust-card";
import { maltaDate } from "@/lib/attendance";
import { requireModule } from "@/lib/modules";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Employee details" };
const nowMs = () => Date.now();

export default async function EmployeePage({ params }: { params: Promise<{ userId: string }> }) {
  const { userId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(userId)) notFound();
  const { profile, level } = await requireModule("attendance", "viewer");
  const isHr = profile.role === "admin" || level === "viewer";
  const supabase = await createClient();
  let people, employees, priv;
  try {
    [people, employees, priv] = await Promise.all([loadTaPeople(supabase), loadEmployees(supabase), isHr ? loadEmployeePrivate(supabase) : Promise.resolve([])]);
  } catch {
    return <DatabaseUpdateNotice isAdmin={profile.role === "admin"} />;
  }
  let person: { id: string; name: string; email: string; first_name: string; last_name: string; avatar_src: string | null } | undefined = people.find((p) => p.id === userId);
  const hasAccess = !!person;
  // Opened from Admin → Users for someone without Time & Attendance: administrators and HR can still fill in details.
  if (!person && isHr) {
    const { data } = await supabase.from("profiles").select("id, first_name, last_name, email").eq("id", userId).maybeSingle();
    if (data) person = { ...data, name: `${data.first_name ?? ""} ${data.last_name ?? ""}`.trim() || data.email, avatar_src: null };
  }
  if (!person) notFound();
  const e = employees.find((x) => x.user_id === userId);
  const today = maltaDate(nowMs());
  const year = Number(today.slice(0, 4));
  const isManager = level === "manager";
  const [balance, adjustments, types, holidays, requests] = await Promise.all([
    loadLeaveBalance(supabase, userId, year),
    loadLeaveAdjustments(supabase, userId),
    loadLeaveTypes(supabase).catch(() => []),
    loadHolidays(supabase, `${year}-01-01`, addDaysISO(today, 550)),
    loadLeaveRequests(supabase, { user: userId, from: `${year - 1}-01-01` }).catch(() => []),
  ]);
  const asPerson = (id: string, name: string) => {
    const x = employees.find((y) => y.user_id === id);
    return { id, name, daily_hours: x?.daily_hours ?? 8, work_days: x?.work_days ?? [1, 2, 3, 4, 5] };
  };
  const myName = `${profile.first_name ?? ""} ${profile.last_name ?? ""}`.trim() || profile.email;
  const pr = priv.find((x) => x.user_id === userId) ?? null;
  return (
    <>
      <Link href="/attendance/employees" className="mb-2 inline-flex h-11 items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> Employees
      </Link>
      <PageHeader
        title={person.name}
        description={
          <span className="inline-flex items-center gap-2">
            <UserAvatar person={person} src={person.avatar_src} size={24} /> {person.email}
          </span>
        }
      />
      {!hasAccess && (
        <p className="mb-4 max-w-3xl rounded-lg bg-warning/15 px-3 py-2 text-sm">
          {person.name} doesn&apos;t have Time &amp; Attendance yet, so they can&apos;t punch in or see these details. Give access in <b>Admin → Modules</b>.
        </p>
      )}
      <div className="grid max-w-3xl gap-5">
      <Card>
        <CardContent className="p-5">
          <EmployeeForm
            key={JSON.stringify([e, pr])}
            userId={userId}
            employee={e ?? EMPLOYEE_DEFAULTS}
            privateDetails={pr}
            canEdit={isHr}
            showPrivate={isHr}
          />
        </CardContent>
      </Card>
      {balance && <LeaveAdjustCard key={JSON.stringify(balance)} userId={userId} balance={balance} adjustments={adjustments} canAdjust={isHr} />}
      {hasAccess && (
        <Card>
          <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0">
            <CardTitle className="text-base">Leave</CardTitle>
            {isManager && (
              <AddLeaveButton
                me={asPerson(profile.id, myName)}
                person={asPerson(userId, person.name)}
                types={types}
                holidays={holidays}
                balance={balance}
                isAdmin={profile.role === "admin"}
              />
            )}
          </CardHeader>
          <CardContent>
            <PersonLeaveList requests={requests} types={types} today={today} canChange={isManager} />
          </CardContent>
        </Card>
      )}
      </div>
    </>
  );
}
