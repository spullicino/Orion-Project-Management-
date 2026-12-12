import type { Metadata } from "next";
import { LeaveView } from "@/components/attendance/leave-view";
import { DatabaseUpdateNotice } from "@/components/database-update-notice";
import { PageHeader } from "@/components/layout/page-header";
import { addDaysISO, maltaDate } from "@/lib/attendance";
import { loadEmployees, loadHolidays, loadLeaveBalance, loadLeaveRequests, loadLeaveTypes, loadTaPeople } from "@/lib/data/attendance";
import { requireModule } from "@/lib/modules";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Leave" };
const nowMs = () => Date.now();

/** Apply for leave, your requests and balance; managers approve here too. */
export default async function LeavePage({ searchParams }: { searchParams: Promise<{ review?: string }> }) {
  const { review } = await searchParams;
  const { profile, level } = await requireModule("attendance");
  const isManager = level === "manager";
  const seesAll = level !== "agent";
  const supabase = await createClient();
  const today = maltaDate(nowMs());
  const year = Number(today.slice(0, 4));

  let types, requests, employees, people, holidays, balance;
  try {
    [types, requests, employees, people, holidays, balance] = await Promise.all([
      loadLeaveTypes(supabase),
      loadLeaveRequests(supabase, { user: seesAll ? null : profile.id, from: `${year - 1}-01-01` }),
      loadEmployees(supabase),
      seesAll ? loadTaPeople(supabase) : Promise.resolve([]),
      loadHolidays(supabase, today.slice(0, 4) + "-01-01", addDaysISO(today, 550)),
      loadLeaveBalance(supabase, profile.id, year),
    ]);
  } catch {
    return (
      <>
        <PageHeader title="Leave" />
        <DatabaseUpdateNotice isAdmin={profile.role === "admin"} />
      </>
    );
  }
  const schedule = new Map(employees.map((e) => [e.user_id, e]));
  const asPerson = (id: string, name: string) => ({ id, name, daily_hours: schedule.get(id)?.daily_hours ?? 8, work_days: schedule.get(id)?.work_days ?? [1, 2, 3, 4, 5] });
  const myName = `${profile.first_name ?? ""} ${profile.last_name ?? ""}`.trim() || profile.email;
  const peopleList = people.map((p) => asPerson(p.id, p.name));
  const names = Object.fromEntries(people.map((p) => [p.id, p.name]));

  // Balances for the people a manager may apply for (for "left after this").
  const balances: Record<string, Awaited<ReturnType<typeof loadLeaveBalance>>> = { [profile.id]: balance };
  if (isManager) {
    const list = await Promise.all(people.filter((p) => p.id !== profile.id).map((p) => loadLeaveBalance(supabase, p.id, year)));
    people.filter((p) => p.id !== profile.id).forEach((p, i) => (balances[p.id] = list[i]));
  }

  const mine = requests.filter((r) => r.user_id === profile.id);
  const pending = isManager ? requests.filter((r) => r.status === "pending" && (r.user_id !== profile.id || profile.role === "admin")).sort((a, b) => a.start_date.localeCompare(b.start_date)) : [];
  const others = seesAll ? requests.filter((r) => r.user_id !== profile.id && (r.status !== "pending" || !isManager)).slice(0, 60) : [];

  return (
    <>
      <PageHeader title="Leave" description={isManager ? "Apply for leave, and approve your team's." : "Apply for leave and see your balance."} />
      <LeaveView
        me={asPerson(profile.id, myName)}
        isManager={isManager}
        today={today}
        balance={balance}
        balances={balances}
        mine={mine}
        pending={pending}
        others={others}
        types={types}
        holidays={holidays}
        people={isManager ? peopleList : null}
        names={names}
        reviewId={review ?? null}
        isAdmin={profile.role === "admin"}
      />
    </>
  );
}
