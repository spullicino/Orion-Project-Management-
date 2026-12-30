"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const TABS = [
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

export function AttendanceTabs({ manager = true, hr = false, employee = false }: { manager?: boolean; hr?: boolean; employee?: boolean }) {
  const pathname = usePathname();
  // Employees: punch and leave. Work locations: managers. Settings: administrators and HR.
  const tabs = employee
    ? TABS.filter((t) => EMPLOYEE_TABS.includes(t.href))
    : TABS.filter((t) => (t.href !== "/attendance/locations" || manager) && (t.href !== "/attendance/settings" || hr));
  return (
    <nav aria-label="Time & Attendance" className="-mx-4 mb-5 flex gap-1 overflow-x-auto border-b px-4 md:mx-0 md:px-0">
      {tabs.map((t) => {
        const active = t.match(pathname);
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex h-11 shrink-0 items-center border-b-2 px-3 text-sm font-medium",
              active ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
