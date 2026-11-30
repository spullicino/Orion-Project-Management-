import type { Metadata } from "next";
import { LeaveCalendar, type CalendarEntry } from "@/components/attendance/leave-calendar";
import { DatabaseUpdateNotice } from "@/components/database-update-notice";
import { PageHeader } from "@/components/layout/page-header";
import { maltaDate } from "@/lib/attendance";
import { loadHolidays, loadLeaveRequests, loadLeaveTypes, loadTaPeople } from "@/lib/data/attendance";
import { requireModule } from "@/lib/modules";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Leave calendar" };
const nowMs = () => Date.now();

/** Who's off when: everyone for managers/HR, your own for employees. */
export default async function LeaveCalendarPage({ searchParams }: { searchParams: Promise<{ month?: string; person?: string }> }) {
  const sp = await searchParams;
  const { profile, level } = await requireModule("attendance");
  const seesAll = level !== "agent";
  const today = maltaDate(nowMs());
  const month = sp.month && /^\d{4}-\d{2}$/.test(sp.month) ? sp.month : today.slice(0, 7);
  const from = `${month}-01`;
  const last = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);
  const supabase = await createClient();
  let types, requests, people, holidays;
  try {
    [types, requests, people, holidays] = await Promise.all([
      loadLeaveTypes(supabase),
      loadLeaveRequests(supabase, { user: seesAll ? sp.person || null : profile.id, from, to: last, limit: 1000 }),
      seesAll ? loadTaPeople(supabase) : Promise.resolve([]),
      loadHolidays(supabase, from, last),
    ]);
  } catch {
    return <DatabaseUpdateNotice isAdmin={profile.role === "admin"} />;
  }
  const type = new Map(types.map((t) => [t.id, t]));
  const entries: CalendarEntry[] = requests.flatMap((r) =>
    r.days
      .filter((d) => (d.status === "approved" || d.status === "pending") && d.day >= from && d.day <= last)
      .map((d) => ({ user_id: r.user_id, day: d.day, hours: d.hours, status: d.status as "approved" | "pending", type: type.get(r.type_id)?.name ?? "Leave", color: type.get(r.type_id)?.color ?? "#64748b" })),
  );
  const myName = `${profile.first_name ?? ""} ${profile.last_name ?? ""}`.trim() || profile.email;
  const names = { ...Object.fromEntries(people.map((p) => [p.id, p.name])), [profile.id]: myName };
  return (
    <>
      <PageHeader title="Leave calendar" description={seesAll ? "Who's off when." : "Your leave and the public holidays."} />
      <LeaveCalendar
        month={month}
        today={today}
        entries={entries}
        holidays={holidays}
        names={names}
        person={seesAll && people.some((p) => p.id === sp.person) ? sp.person! : ""}
        people={seesAll ? people.map((p) => ({ id: p.id, name: p.name })) : null}
      />
    </>
  );
}
