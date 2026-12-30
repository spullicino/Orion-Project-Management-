import { notFound } from "next/navigation";
import { UnreadProvider } from "@/components/chat/unread-provider";
import { AttendanceSettings } from "@/components/attendance/attendance-settings";
import { EmployeeTable, ProjectTable } from "@/components/attendance/report-tables";
import { computeCosting } from "@/lib/costing";
import { DayEditor } from "@/components/attendance/day-editor";
import { DaysList } from "@/components/attendance/days-list";
import { LeaveCalendar } from "@/components/attendance/leave-calendar";
import { LeaveBalancesView } from "@/components/attendance/leave-balances-view";
import { LeaveView } from "@/components/attendance/leave-view";
import { DayRows } from "@/components/attendance/day-rows";
import { EmployeeForm } from "@/components/attendance/employee-form";
import { LocationsView } from "@/components/attendance/locations-view";
import { PunchPanel } from "@/components/attendance/punch-panel";
import { TimesheetView } from "@/components/attendance/timesheet-view";
import { BottomTabs } from "@/components/layout/bottom-tabs";
import { MobileHeader } from "@/components/layout/mobile-header";
import { PageHeader } from "@/components/layout/page-header";
import { NotificationsProvider } from "@/components/notifications/notifications-provider";
import { Card, CardContent } from "@/components/ui/card";
import { dayRows, pairShifts, type Punch } from "@/lib/attendance";
import type { Profile } from "@/types/database";

const nowMs = () => Date.now();

/** Development-only: Time & Attendance screens with sample data. */
export default async function AttendancePreview({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  if (process.env.NODE_ENV !== "development") notFound();
  const view = (await searchParams).view ?? "punch";
  const now = nowMs();
  const iso = (hoursAgo: number) => new Date(now - hoursAgo * 3600000).toISOString();
  const profile: Profile = {
    id: "me", first_name: "Sarah", last_name: "Pullicino", email: "sarah@example.com", phone: null, avatar_url: null,
    role: "admin", status: "active", approved_by: null, approved_at: null, created_at: iso(1000), updated_at: iso(1000),
  } as Profile;
  const p = (id: string, user: string, kind: "in" | "out", h: number, extra: Partial<Punch> = {}): Punch => ({
    id, user_id: user, kind, at: iso(h), place: "on_site", location_name: "Head office", distance_m: 22, accuracy_m: 12, lat: 35.8989, lng: 14.5146,
    project_id: null, note: null, source: "app", edited_at: null, edit_reason: null, original_at: null, ...extra,
  });
  const punches = [
    p("1", "a", "in", 30), p("2", "a", "out", 26), p("3", "a", "in", 25.5, { place: "away", distance_m: 1240 }), p("4", "a", "out", 21),
    p("5", "b", "in", 29, { place: "no_location", lat: null, lng: null, accuracy_m: null, distance_m: null }),
    p("6", "b", "out", 20, { source: "manager", edited_at: iso(2), edit_reason: "Forgot to punch out — left at 17:00", original_at: null }),
    p("7", "a", "in", 4), p("8", "b", "in", 3, { source: "offline" }),
  ];
  const rows = dayRows(pairShifts(punches, now));
  const names = { a: "Joseph Borg", b: "Maria Camilleri" };

  return (
    <UnreadProvider initial={0}>
      <NotificationsProvider userId="me" initial={1}>
        <MobileHeader profile={profile} avatarUrl={null} />
        <main className="mx-auto max-w-3xl px-4 py-6">
          {view === "punch" && (
            <>
              <PageHeader title="Time & Attendance" description="Punch in when you start and out when you finish (and for breaks)." />
              <Card className="mb-6">
                <CardContent className="p-5">
                  <PunchPanel userId="me" last={{ kind: "in", at: iso(3.2) }} nowMs={now} noticeSeen={false} projects={[{ id: "p1", name: "Valletta Office Fit-out" }]} />
                </CardContent>
              </Card>
              <Card className="mb-6">
                <CardContent className="p-5">
                  <PunchPanel userId="me2" last={{ kind: "out", at: iso(14) }} nowMs={now} noticeSeen projects={[{ id: "p1", name: "Valletta Office Fit-out" }]} />
                </CardContent>
              </Card>
              <h2 className="mb-3 text-lg font-semibold">This week</h2>
              <DayRows rows={rows.filter((r) => r.userId === "a")} />
            </>
          )}
          {view === "timesheets" && (
            <TimesheetView
              rows={rows}
              people={[{ id: "a", name: names.a }, { id: "b", name: names.b }]}
              from="2026-11-23"
              to="2026-11-28"
              person=""
              presets={[{ label: "This week", from: "2026-11-23", to: "2026-11-28" }, { label: "Last week", from: "2026-11-16", to: "2026-11-22" }]}
              nowLocal="2026-11-28T17:00"
            />
          )}
          {view === "employee" && (
            <Card>
              <CardContent className="p-5">
                <EmployeeForm
                  userId="a"
                  employee={{ employee_no: "E001", position: "Electrician", start_date: "2024-03-01", daily_hours: 8, work_days: [1, 2, 3, 4, 5], ot_multiplier: 1.5, annual_leave_hours: 192 }}
                  privateDetails={{ id_card_no: "123456M", hourly_cost: 14.5 }}
                  canEdit
                  showPrivate
                />
              </CardContent>
            </Card>
          )}
          {(view === "leave" || view === "calendar") && (() => {
            const types = [
              { id: "t1", name: "Annual leave", paid: true, deducts_annual: true, needs_certificate: false, color: "#2d57a3", position: 1, active: true },
              { id: "t2", name: "Sick leave", paid: true, deducts_annual: false, needs_certificate: true, color: "#dc2626", position: 2, active: true },
            ];
            const req = (id: string, user: string, type: string, from: string, to: string, status: "pending" | "approved" | "partly_approved", days: string[], note: string | null = null) => ({
              id, user_id: user, type_id: type, start_date: from, end_date: to, unit: "day" as const, note, status, requested_by: user, decided_by: null, decided_at: null,
              decision_note: null, certificate_path: null, certificate_name: null, created_at: from,
              days: days.map((d) => ({ day: d, hours: 8, status: (status === "pending" ? "pending" : "approved") as "pending" | "approved" })),
            });
            const names = { a: "Joseph Borg", b: "Maria Camilleri", me: "Sarah Pullicino" };
            if (view === "calendar")
              return (
                <LeaveCalendar
                  month="2026-12" today="2026-12-01" names={names} person="" people={[{ id: "a", name: names.a }, { id: "b", name: names.b }]}
                  holidays={[{ day: "2026-12-08", name: "Immaculate Conception" }, { day: "2026-12-13", name: "Republic Day" }, { day: "2026-12-25", name: "Christmas Day" }]}
                  entries={[
                    ...["2026-12-07", "2026-12-09"].map((d) => ({ user_id: "a", day: d, hours: 8, status: "approved" as const, type: "Annual leave", color: "#2d57a3" })),
                    ...["2026-12-09", "2026-12-10", "2026-12-11"].map((d) => ({ user_id: "b", day: d, hours: 8, status: "pending" as const, type: "Annual leave", color: "#2d57a3" })),
                    { user_id: "me", day: "2026-12-14", hours: 8, status: "approved" as const, type: "Sick leave", color: "#dc2626" },
                  ]}
                />
              );
            return (
              <LeaveView
                me={{ id: "me", name: names.me, daily_hours: 8, work_days: [1, 2, 3, 4, 5] }}
                isManager today="2026-12-01"
                balance={{ year: 2026, allowance: 192, adjustments: -96, taken: 40, booked: 16, pending: 8, remaining: 40, daily_hours: 8 }}
                balances={{}}
                mine={[req("r3", "me", "t1", "2026-12-21", "2026-12-24", "approved", ["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24"])]}
                pending={[req("r1", "b", "t1", "2026-12-09", "2026-12-11", "pending", ["2026-12-09", "2026-12-10", "2026-12-11"], "Family wedding in Gozo")]}
                others={[req("r2", "a", "t2", "2026-11-23", "2026-11-23", "approved", ["2026-11-23"])]}
                types={types}
                holidays={[{ day: "2026-12-08", name: "Immaculate Conception" }]}
                people={[
                  { id: "me", name: names.me, daily_hours: 8, work_days: [1, 2, 3, 4, 5] },
                  { id: "a", name: names.a, daily_hours: 8, work_days: [1, 2, 3, 4, 5] },
                  { id: "b", name: names.b, daily_hours: 8, work_days: [1, 2, 3, 4, 5] },
                ]}
                isAdmin
                names={names}
                reviewId={null}
              />
            );
          })()}
          {view === "balances" && (
            <LeaveBalancesView
              year={2027}
              years={[2026, 2027, 2028]}
              rows={[
                { id: "a", name: "Joseph Borg", daily_hours: 8, balance: { year: 2027, allowance: 192, adjustments: 0, taken: 0, booked: 16, pending: 0, remaining: 176, daily_hours: 8 } },
                { id: "b", name: "Maria Camilleri", daily_hours: 8, balance: { year: 2027, allowance: 200, adjustments: 24, taken: 0, booked: 0, pending: 8, remaining: 224, daily_hours: 8 } },
                { id: "c", name: "Karl Vella", daily_hours: 7.5, balance: { year: 2027, allowance: 180, adjustments: 0, taken: 0, booked: 0, pending: 0, remaining: 180, daily_hours: 7.5 } },
              ]}
            />
          )}
          {view === "days" && (
            <DaysList
              date="2026-11-27" today="2026-11-30" label="Friday 27 November" prev="2026-11-26" next="2026-11-28" canApprove
              rows={[
                { user: { id: "a", name: "Joseph Borg", first_name: "Joseph", last_name: "Borg", email: "j@x", avatar_src: null }, punchedMin: 510, approvedMin: null, approved: false, status: null, complete: true, hasPunches: true, leave: null, draft: [] },
                { user: { id: "b", name: "Maria Camilleri", first_name: "Maria", last_name: "Camilleri", email: "m@x", avatar_src: null }, punchedMin: 240, approvedMin: null, approved: false, status: null, complete: false, hasPunches: true, leave: null, draft: [] },
                { user: { id: "c", name: "Karl Vella", first_name: "Karl", last_name: "Vella", email: "k@x", avatar_src: null }, punchedMin: 480, approvedMin: 480, approved: true, status: "working", complete: true, hasPunches: true, leave: null, draft: [] },
                { user: { id: "d", name: "Ruth Grech", first_name: "Ruth", last_name: "Grech", email: "r@x", avatar_src: null }, punchedMin: 0, approvedMin: null, approved: false, status: null, complete: false, hasPunches: false, leave: "Annual leave (8 h)", draft: [] },
              ]}
            />
          )}
          {view === "day" && (
            <DayEditor
              userId="a" day="2026-11-27" initialStatus="working" initialNote={null} approved={null} canEdit punchedMin={510} onLeave={null}
              initialLines={[
                { kind: "project", project_id: "p1", ticket_id: null, label: null, start: "07:30", end: "13:00", break_min: 30 },
                { kind: "other", project_id: null, ticket_id: null, label: "Service call – Mosta", start: "13:30", end: "16:30", break_min: 0 },
              ]}
              projects={[{ id: "p1", label: "Valletta Office Fit-out" }, { id: "p2", label: "Mosta Solar" }]}
              tickets={[{ id: "t1", label: "OGT-1042 – CCTV camera offline" }]}
            />
          )}
          {view === "report" && (() => {
            const c = computeCosting({
              from: "2026-11-23", to: "2026-11-27", today: "2026-11-30", nowMs: now,
              people: [{ id: "a", name: "Joseph Borg" }, { id: "b", name: "Maria Camilleri" }],
              schedules: {}, rates: { a: 14.5, b: 16 }, rules: { ot_after_daily_hours: 8, ot_saturday: true, ot_sunday: true, ot_public_holidays: true },
              holidays: new Set(), punches: [], leave: [{ user_id: "b", day: "2026-11-26", hours: 8, type_id: "AL" }], leaveTypes: { AL: { name: "Annual leave", paid: true } },
              projects: { p1: { name: "Valletta Office Fit-out", budget_hours: 500 }, p2: { name: "Mosta Solar", budget_hours: 120 } }, tickets: {},
              days: ["2026-11-23", "2026-11-24", "2026-11-25"].flatMap((day) => [
                { user_id: "a", day, status: "working" as const, note: null, approved_by: "m", approved_at: "x", lines: [{ kind: "project" as const, project_id: "p1", ticket_id: null, label: null, start: "07:00", end: "17:30", break_min: 30, minutes: 600 }] },
                { user_id: "b", day, status: "working" as const, note: null, approved_by: "m", approved_at: "x", lines: [{ kind: "project" as const, project_id: "p2", ticket_id: null, label: null, start: "07:30", end: "13:00", break_min: 0, minutes: 330 }, { kind: "other" as const, project_id: null, ticket_id: null, label: "Service call", start: "13:30", end: "16:00", break_min: 0, minutes: 150 }] },
              ]),
            });
            return (
              <div className="grid gap-6">
                <ProjectTable rows={c.projects} toDate={{ p1: 412 * 60, p2: 131 * 60 }} showCost />
                <EmployeeTable rows={c.employees} leaveTypes={["Annual leave", "Sick leave"]} showCost />
              </div>
            );
          })()}
          {view === "settings" && (
            <AttendanceSettings
              settings={{ ot_after_daily_hours: 8, ot_saturday: true, ot_sunday: true, ot_public_holidays: true }}
              leaveTypes={[
                ["Annual leave", true, true, false, "#2d57a3"],
                ["Sick leave", true, false, true, "#dc2626"],
                ["Unpaid leave", false, false, false, "#64748b"],
                ["Bereavement", true, false, false, "#475569"],
                ["Marriage", true, false, false, "#db2777"],
                ["Birth", true, false, true, "#7c3aed"],
                ["Injury", true, false, true, "#ea580c"],
                ["Time off in lieu", true, false, false, "#0d9488"],
              ].map(([name, paid, deducts_annual, needs_certificate, color], i) => ({
                id: `t${i}`, name: name as string, paid: paid as boolean, deducts_annual: deducts_annual as boolean, needs_certificate: needs_certificate as boolean, color: color as string, position: i, active: true,
              }))}
            />
          )}
          {view === "locations" && (
            <LocationsView
              projects={[{ id: "p1", name: "Valletta Office Fit-out" }]}
              locations={[
                { id: "l1", name: "Head office", project_id: null, lat: 35.8989, lng: 14.5146, radius_m: 150, active: true },
                { id: "l2", name: "Mosta site", project_id: "p1", lat: 35.9097, lng: 14.4256, radius_m: 250, active: false },
              ]}
            />
          )}
        </main>
        <BottomTabs role="manager" aftersales attendance punchedIn ticketCount={2} />
      </NotificationsProvider>
    </UnreadProvider>
  );
}
