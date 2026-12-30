"use client";

import { SectionTabs, type SectionTab } from "@/components/ui/section-tabs";

const TABS: (SectionTab & { match: (p: string) => boolean })[] = [
  { href: "/attendance", label: "Punch", match: (p: string) => p === "/attendance" },
  { href: "/attendance/leave", label: "Leave", match: (p: string) => p === "/attendance/leave" },
  { href: "/attendance/leave/calendar", label: "Leave calendar", match: (p: string) => p.startsWith("/attendance/leave/calendar") },
  { href: "/attendance/overview", label: "Attendance overview", match: (p: string) => p.startsWith("/attendance/overview") },
  { href: "/attendance/team", label: "Who's in", match: (p: string) => p.startsWith("/attendance/team") },
  { href: "/attendance/days", label: "Daily hours", match: (p: string) => p.startsWith("/attendance/days") },
  { href: "/attendance/timesheets", label: "Timesheets", match: (p: string) => p.startsWith("/attendance/timesheets") },
  { href: "/attendance/reports", label: "Reports", match: (p: string) => p.startsWith("/attendance/reports") },
  { href: "/attendance/employees", label: "Employees", match: (p: string) => p.startsWith("/attendance/employees") },
  { href: "/attendance/locations", label: "Work locations", match: (p: string) => p.startsWith("/attendance/locations") },
  { href: "/attendance/settings", label: "Settings", match: (p: string) => p.startsWith("/attendance/settings") },
];

/** Managers' tabs in Time & Attendance. */
const EMPLOYEE_TABS = ["/attendance", "/attendance/leave", "/attendance/leave/calendar"];

/** Which tabs this person gets (pure, so it can be tested). */
export function attendanceTabs({ manager = true, hr = false, employee = false }: { manager?: boolean; hr?: boolean; employee?: boolean }) {
  // Employees: punch and leave. Work locations: managers. Settings: administrators and HR.
  return employee
    ? TABS.filter((t) => EMPLOYEE_TABS.includes(t.href))
    : TABS.filter((t) => (t.href !== "/attendance/locations" || manager) && (t.href !== "/attendance/settings" || hr));
}

/**
 * Time & Attendance tabs — the shared section tabs (like a project's and Aftersales'):
 * on computers they wrap onto a second row rather than run off the edge (Settings was
 * clipped at 1920px with a scrollbar); on phones they scroll, with the › and fade.
 */
export function AttendanceTabs(access: { manager?: boolean; hr?: boolean; employee?: boolean }) {
  return <SectionTabs tabs={attendanceTabs(access)} label="Time & Attendance" />;
}
