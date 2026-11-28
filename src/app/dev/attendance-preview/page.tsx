import { notFound } from "next/navigation";
import { UnreadProvider } from "@/components/chat/unread-provider";
import { DayRows } from "@/components/attendance/day-rows";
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
        <BottomTabs isManager aftersales attendance punchedIn ticketCount={2} />
      </NotificationsProvider>
    </UnreadProvider>
  );
}
