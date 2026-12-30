"use client";

import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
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
 * Phones: which tabs are only partly on screen (hidden until scrolled to, so
 * no label shows cut in half behind the fade or ›). `reserve` is room kept
 * free at each edge for the fade / › button. Pure, so it can be tested.
 */
export function clippedTabs(view: { left: number; right: number }, tabs: { left: number; right: number }[], reserve = { left: 0, right: 0 }): boolean[] {
  const lo = view.left + reserve.left - 0.5;
  const hi = view.right - reserve.right + 0.5;
  return tabs.map((t) => t.left < lo || t.right > hi);
}

/**
 * The tab row at the top of a section (like Project, Aftersales and
 * Time & Attendance today). Links, the open one underlined in blue with
 * aria-current="page".
 * - Phones: scrolls sideways to the screen edges, keeps the open tab in view,
 *   snaps to whole tabs, and shows a › button while more tabs are off-screen.
 *   A tab that only partly fits is hidden until scrolled to (never a cut label).
 * - Computers: denser, and wraps onto a second row rather than hiding tabs.
 *   Icons show from 1536px wide, where there's room for them.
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
  // Phones: is there more to scroll to on either side?
  const [more, setMore] = useState({ left: false, right: false });
  const [clipped, setClipped] = useState<boolean[]>([]);
  useEffect(() => {
    const box = nav.current;
    if (!box) return;
    const update = () => {
      const m = { left: box.scrollLeft > 1, right: box.scrollLeft + box.clientWidth < box.scrollWidth - 1 };
      setMore((o) => (o.left === m.left && o.right === m.right ? o : m));
      // Only on phones (the strip scrolls there); computers wrap instead.
      const phone = getComputedStyle(box).overflowX !== "visible";
      const b = box.getBoundingClientRect();
      const items = [...box.querySelectorAll<HTMLElement>(":scope > ul > li")].map((li) => li.getBoundingClientRect());
      const next = phone ? clippedTabs(b, items, { left: m.left ? 16 : 0, right: m.right ? 40 : 0 }) : items.map(() => false);
      setClipped((o) => (o.length === next.length && o.every((v, i) => v === next[i]) ? o : next));
    };
    update();
    box.addEventListener("scroll", update, { passive: true });
    const ro = new ResizeObserver(update);
    ro.observe(box);
    if (box.firstElementChild) ro.observe(box.firstElementChild);
    return () => {
      box.removeEventListener("scroll", update);
      ro.disconnect();
    };
  }, []);
  /** › : bring the first tab that's off to the right to the left edge. */
  function scrollOn() {
    const box = nav.current;
    if (!box) return;
    const b = box.getBoundingClientRect();
    const items = [...box.querySelectorAll<HTMLElement>(":scope > ul > li")];
    const next = items.find((li) => li.getBoundingClientRect().right > b.right - 40);
    box.scrollBy({ left: next ? next.getBoundingClientRect().left - b.left - 16 : b.width * 0.8, behavior: "smooth" });
  }
  return (
    <div className={cn("relative -mx-4 mb-5 md:mx-0", className)}>
    <nav
      ref={nav}
      aria-label={label}
      className="snap-x snap-proximity scroll-px-4 overflow-x-auto overscroll-x-contain border-b px-4 [scrollbar-width:none] md:snap-none md:overflow-visible md:px-0"
    >
      <ul className="flex gap-1 md:flex-wrap md:gap-x-0.5">
        {tabs.map((t, i) => {
          const on = i === active;
          const Icon = t.icon;
          return (
            <li key={t.href} data-clipped={clipped[i] || undefined} className={cn("shrink-0 snap-start transition-opacity duration-150", clipped[i] && "pointer-events-none opacity-0 md:pointer-events-auto md:opacity-100")}>
              <Link
                href={t.href}
                aria-current={on ? "page" : undefined}
                className={cn(
                  "flex h-12 items-center gap-2 whitespace-nowrap border-b-2 px-3 text-sm font-medium md:h-11 md:px-2",
                  "rounded-t-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                  on ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                {Icon && <Icon className="size-4 md:max-2xl:hidden" aria-hidden />}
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
      {more.left && <div aria-hidden className="pointer-events-none absolute inset-y-0 left-0 w-8 bg-gradient-to-r from-background to-transparent md:hidden" />}
      {more.right && (
        <button
          type="button"
          data-more-tabs
          onClick={scrollOn}
          tabIndex={-1}
          aria-label="More tabs"
          className="absolute bottom-px right-0 top-0 flex w-11 items-center justify-center bg-gradient-to-l from-background from-60% to-transparent text-muted-foreground md:hidden"
        >
          <ChevronRight className="size-5" aria-hidden />
        </button>
      )}
    </div>
  );
}
