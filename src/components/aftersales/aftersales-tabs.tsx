"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { aftersalesTabsFor } from "@/lib/aftersales-model";
import { cn } from "@/lib/utils";

/**
 * Tickets · Visits · Maintenance · Report · Settings. "Visits" (not "Schedule" — that's the calendar
 * in the top bar), and no customer list here: clients have one home, Clients & sites.
 * Report and Settings only for people who run Aftersales (`canManage`).
 */
const match = (href: string, p: string) => (href === "/aftersales" ? p === "/aftersales" || p.startsWith("/aftersales/tickets") : p.startsWith(href));

export function AftersalesTabs({ canManage }: { canManage: boolean }) {
  const pathname = usePathname();
  const TABS = aftersalesTabsFor(canManage);
  return (
    <nav aria-label="Aftersales" className="-mx-4 mb-5 flex gap-1 overflow-x-auto border-b px-4 md:mx-0 md:px-0">
      {TABS.map((t) => {
        const active = match(t.href, pathname);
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
