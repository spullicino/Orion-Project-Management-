import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { EmployeeForm } from "@/components/attendance/employee-form";
import { DatabaseUpdateNotice } from "@/components/database-update-notice";
import { PageHeader } from "@/components/layout/page-header";
import { UserAvatar } from "@/components/ui/avatar";
import { Card, CardContent } from "@/components/ui/card";
import { EMPLOYEE_DEFAULTS, loadEmployeePrivate, loadEmployees, loadLeaveAdjustments, loadLeaveBalance, loadTaPeople } from "@/lib/data/attendance";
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
  const [balance, adjustments] = await Promise.all([
    loadLeaveBalance(supabase, userId, Number(maltaDate(nowMs()).slice(0, 4))),
    loadLeaveAdjustments(supabase, userId),
  ]);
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
      </div>
    </>
  );
}
