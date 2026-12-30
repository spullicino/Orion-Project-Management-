"use client";

import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

export type SectionTab = {
  href: string;
  label: string;
  icon?: LucideIcon;
  /** A number after the label (e.g. open tickets); hidden when 0 unless showZero. */
  count?: number;
  showZero?: boolean;
  /** Is this tab open? Defaults to: the address is href or starts with href + "/". */
  match?: (pathname: string) => boolean;
  /** Only highlight when the address is exactly href. */
  exact?: boolean;
};

/** Which tab is open (pure, so it can be tested). The first match wins. */
export function activeTabIndex(tabs: SectionTab[], pathname: string): number {
  return tabs.findIndex((t) =>
    t.match ? t.match(pathname) : t.exact ? pathname === t.href : pathname === t.href || pathname.startsWith(`${t.href}/`),
  );
}

/**
 * The tab row at the top of a section (like Project, Aftersales and
 * Time & Attendance today). Links, the open one underlined in blue with
 * aria-current="page". On phones it scrolls sideways to the screen edges and
 * keeps the open tab in view; on computers it's a little denser.
 */
export function SectionTabs({ tabs, label, className }: { tabs: SectionTab[]; /** e.g. "Aftersales" */ label: string; className?: string }) {
  const pathname = usePathname();
  const nav = useRef<HTMLElement>(null);
  const active = activeTabIndex(tabs, pathname);
  useEffect(() => {
    const box = nav.current;
    const el = box?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!box || !el) return;
    const a = el.getBoundingClientRect(), b = box.getBoundingClientRect();
    if (a.left < b.left || a.right > b.right) box.scrollLeft += a.left - b.left - (b.width - a.width) / 2;
  }, [pathname]);
  return (
    <nav
      ref={nav}
      aria-label={label}
      className={cn("-mx-4 mb-5 overflow-x-auto overscroll-x-contain border-b px-4 [scrollbar-width:none] md:mx-0 md:px-0", className)}
    >
      <ul className="flex gap-1">
        {tabs.map((t, i) => {
          const on = i === active;
          const Icon = t.icon;
          return (
            <li key={t.href} className="shrink-0">
              <Link
                href={t.href}
                aria-current={on ? "page" : undefined}
                className={cn(
                  "flex h-12 items-center gap-2 whitespace-nowrap border-b-2 px-3 text-sm font-medium md:h-11 md:px-2.5",
                  "rounded-t-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                  on ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                {Icon && <Icon className="size-4" aria-hidden />}
                {t.label}
                {t.count !== undefined && (t.count > 0 || t.showZero) && (
                  <span
                    className={cn(
                      "min-w-5 rounded-full px-1.5 text-center text-xs font-semibold tabular-nums",
                      on ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
                    )}
                  >
                    {t.count}
                  </span>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
