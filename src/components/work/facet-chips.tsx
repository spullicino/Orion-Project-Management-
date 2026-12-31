"use client";

import { Loader2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useOptimistic, useRef, useTransition } from "react";
import { ScrollRow } from "@/components/lists/list-controls";
import { plainClick } from "@/lib/list-url";
import { cn } from "@/lib/utils";

export type FacetItem = { key: string; label: string; href: string; count?: number };

/**
 * Filter pills (14C). Mouse, touch and keyboard (Enter) all go through one click handler: the pill
 * you chose lights up at once and the row says it's loading, then the router opens the new address.
 * If the router doesn't get there (it finished without moving, or nothing came back in 12 s), the
 * browser loads the address itself — a pill never just takes focus and does nothing.
 * Still real links: open in a new tab, copy the link, and work before the page's script has loaded.
 */
export function FacetChips({ label, items, current }: { label: string; items: FacetItem[]; current: string | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [chosen, choose] = useOptimistic(current ?? "", (_now: string, next: string) => next);
  const target = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const here = () => window.location.pathname + window.location.search;

  // The navigation finished: arrived → done; didn't move → load it the plain way.
  useEffect(() => {
    if (pending || !target.current) return;
    const t = target.current;
    target.current = null;
    clearTimeout(timer.current);
    if (here() !== t) window.location.assign(t);
  }, [pending]);
  useEffect(() => () => clearTimeout(timer.current), []);

  const go = (e: React.MouseEvent<HTMLAnchorElement>, i: FacetItem) => {
    if (!plainClick(e)) return; // new tab, etc.: the browser does it
    e.preventDefault();
    if (here() === i.href) return;
    target.current = i.href;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => target.current && here() !== target.current && window.location.assign(target.current), 12_000);
    start(() => {
      choose(i.key);
      router.push(i.href, { scroll: false });
    });
  };

  return (
    <nav aria-label={label} className="mb-4" aria-busy={pending || undefined} data-facets={label}>
      <ScrollRow label={label} current={chosen}>
        {items.map((i) => {
          const on = i.key === chosen;
          return (
            <Link
              key={i.key || "all"}
              href={i.href}
              onClick={(e) => go(e, i)}
              aria-current={on ? "page" : undefined}
              data-chip={i.key || "all"}
              data-count={i.count}
              className={cn(
                "inline-flex h-11 shrink-0 cursor-pointer touch-manipulation items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-sm font-medium md:h-9 md:px-4",
                on ? "border-primary bg-primary text-primary-foreground" : "bg-card text-muted-foreground hover:bg-accent hover:text-foreground",
              )}
            >
              {on && pending && <Loader2 className="size-3.5 animate-spin" aria-hidden data-chip-loading />}
              {i.label}
              {i.count !== undefined && <span className={cn("rounded-full px-1.5 text-xs tabular-nums", on ? "bg-primary-foreground/20" : "bg-muted")}>{i.count}</span>}
            </Link>
          );
        })}
      </ScrollRow>
      {pending && <span className="sr-only" role="status">Loading…</span>}
    </nav>
  );
}
