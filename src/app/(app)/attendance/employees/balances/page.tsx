import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { LeaveBalancesView } from "@/components/attendance/leave-balances-view";
import { DatabaseUpdateNotice } from "@/components/database-update-notice";
import { PageHeader } from "@/components/layout/page-header";
import { maltaDate } from "@/lib/attendance";
import { loadEmployees, loadLeaveBalance, loadTaPeople } from "@/lib/data/attendance";
import { requireModule } from "@/lib/modules";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Leave balances" };
const nowMs = () => Date.now();

/** Administrators and HR: everyone's annual leave for a year, and opening balances in one go. */
export default async function LeaveBalancesPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const { profile, level } = await requireModule("attendance", "viewer");
  const isHr = profile.role === "admin" || level === "viewer";
  if (!isHr) redirect("/attendance/employees");
  const thisYear = Number(maltaDate(nowMs()).slice(0, 4));
  const asked = Number((await searchParams).year);
  const year = asked >= thisYear - 1 && asked <= thisYear + 1 ? asked : thisYear;
  const supabase = await createClient();
  let people, employees;
  try {
    [people, employees] = await Promise.all([loadTaPeople(supabase), loadEmployees(supabase)]);
  } catch {
    return <DatabaseUpdateNotice isAdmin={profile.role === "admin"} />;
  }
  const balances = await Promise.all(people.map((p) => loadLeaveBalance(supabase, p.id, year)));
  const daily = new Map(employees.map((e) => [e.user_id, e.daily_hours]));
  const rows = people.flatMap((p, i) => {
    const b = balances[i];
    return b ? [{ id: p.id, name: p.name, daily_hours: daily.get(p.id) ?? b.daily_hours ?? 8, balance: b }] : [];
  });
  return (
    <>
      <Link href="/attendance/employees" className="mb-2 inline-flex h-11 items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> Employees
      </Link>
      <PageHeader title="Leave balances" description="Everyone's annual leave for the year. Type hours to add (or − to take off) for each person — e.g. leave carried over — then save them all at once." />
      <LeaveBalancesView key={year} year={year} years={[thisYear - 1, thisYear, thisYear + 1]} rows={rows} />
    </>
  );
}
