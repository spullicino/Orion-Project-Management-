"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const TABS = [
  { href: "/attendance", label: "Punch", match: (p: string) => p === "/attendance" },
  { href: "/attendance/team", label: "Who's in", match: (p: string) => p.startsWith("/attendance/team") },
  { href: "/attendance/timesheets", label: "Timesheets", match: (p: string) => p.startsWith("/attendance/timesheets") },
  { href: "/attendance/locations", label: "Work locations", match: (p: string) => p.startsWith("/attendance/locations") },
];

/** Managers' tabs in Time & Attendance. */
export function AttendanceTabs({ manager = true }: { manager?: boolean }) {
  const pathname = usePathname();
  const tabs = manager ? TABS : TABS.filter((t) => t.href !== "/attendance/locations");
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
