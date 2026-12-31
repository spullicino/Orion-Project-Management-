"use client";

import { ArrowDownUp, ChevronLeft, ChevronRight, Download, Filter, Loader2, Search, SlidersHorizontal, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useOptimistic, useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { toCsv, type Option } from "@/lib/list-views";
import { cn } from "@/lib/utils";

type Patch = Record<string, string | null | undefined>;
const apply = (base: string, patch: Patch) => {
  const next = new URLSearchParams(base);
  for (const [k, v] of Object.entries(patch)) {
    if (v) next.set(k, v);
    else next.delete(k);
  }
  return next.toString();
};

/**
 * Lists already loaded whole: filters, sort and view live in the address without asking the server
 * again (Next's router follows history.pushState). Each change is a step in the history, so Back goes
 * to the list as it was; reloading or sharing the link opens the same list.
 */
export function useUrlState() {
  const params = useSearchParams();
  const pathname = usePathname();
  const set = useCallback(
    (patch: Patch) => {
      const now = window.location.search.replace(/^\?/, "");
      const qs = apply(now, patch);
      if (qs === now) return; // nothing changed: no extra Back step
      window.history.pushState(null, "", qs ? `${pathname}?${qs}` : pathname);
    },
    [pathname],
  );
  return [params, set] as const;
}

/** How long typing waits before the search goes into the address (one Back step per search, not per letter). */
export const SEARCH_DEBOUNCE_MS = 400;

/**
 * A search box tied to ?<key>=: what's typed filters at once; the address catches up after a pause
 * (or straight away on Enter / leaving the box). Back / Forward put the box back to the address.
 */
export function useSearchText(value: string, commit: (v: string | null) => void) {
  const [text, setText] = useState(value);
  const sent = useRef(value);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The address changed by itself (Back, Forward, a removed chip): show it.
  useEffect(() => {
    if (value !== sent.current) {
      sent.current = value;
      setText(value);
    }
  }, [value]);
  const flush = useCallback(
    (v: string) => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      const next = v.trim();
      if (next === sent.current) return;
      sent.current = next;
      commit(next || null);
    },
    [commit],
  );
  const change = useCallback(
    (v: string) => {
      setText(v);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => flush(v), SEARCH_DEBOUNCE_MS);
    },
    [flush],
  );
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);
  /** Empty the box without its own history step (the caller changes the address once, e.g. Clear all). */
  const reset = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    sent.current = "";
    setText("");
  };
  return { text, change, flush: () => flush(text), clear: () => (setText(""), flush("")), reset };
}

/** The sort as a chip (removable) when it isn't the list's usual order — so the Filters number always equals the chips. */
/** The sort as a removable chip, unless it's the usual one (a reversed column — `reversed` — always shows). */
export function sortChip<K extends string>(options: Option<K>[], value: K, usual: K, onRemove: () => void, reversed = false): FilterChip[] {
  return value === usual && !reversed ? [] : [{ key: "sort", label: `Sorted: ${options.find((o) => o.key === value)?.label ?? value}`, onRemove }];
}

/**
 * Lists the server filters (Tickets): the new choice shows at once (the tab, the chips) while the server
 * answers, and the list is dimmed meanwhile — never the old list under the new tab.
 */
export function useServerUrlState() {
  const params = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [qs, setQs] = useOptimistic(params.toString(), (_now: string, next: string) => next);
  // The address we last asked for. Each change starts from it — never from what an older render saw —
  // so two quick changes (a chip, then Clear all) can't undo each other.
  const intended = useRef(params.toString());
  const url = params.toString();
  const go = useCallback(
    (next: string) => {
      start(() => {
        setQs(next);
        // A step in the history: Back returns to the previous view / filters.
        router.push(next ? `${pathname}?${next}` : pathname, { scroll: false });
      });
    },
    [pathname, router, setQs],
  );
  // Back / Forward: the address the browser went to is now the one we want.
  useEffect(() => {
    const onPop = () => void (intended.current = window.location.search.replace(/^\?/, ""));
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  // When loading has finished, the address (and so the list, counts and chips) must be the one asked
  // for. If a change was overtaken and didn't land, ask once more — never leave the list behind it.
  const retried = useRef<string | null>(null);
  useEffect(() => {
    if (pending || url === intended.current) return;
    if (retried.current === intended.current) {
      intended.current = url; // tried twice: accept what the page shows rather than loop
      return;
    }
    retried.current = intended.current;
    go(intended.current);
  }, [url, pending, go]);
  const set = useCallback(
    (patch: Patch) => {
      const next = apply(intended.current, patch);
      if (next === intended.current) return;
      intended.current = next;
      retried.current = null;
      go(next);
    },
    [go],
  );
  return [new URLSearchParams(qs), set, pending] as const;
}

/** Width of the edge fade + arrow (w-16). */
const FADE_PX = 64;

/** A row that scrolls sideways on phones, with a fade at the edge while there's more to see. */
export function ScrollRow({ label, children, className, role = "navigation", current }: { label: string; children: React.ReactNode; className?: string; role?: "navigation" | "tablist" | "group"; /** The chosen tab: brought into view on arrival (deep links) and when it changes. */ current?: string | null }) {
  const ref = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState({ left: false, right: false });
  useEffect(() => {
    const el = ref.current;
    const on = el?.querySelector<HTMLElement>('[aria-selected="true"], [aria-current="page"]');
    if (!el || !on || el.scrollWidth <= el.clientWidth) return;
    const left = on.offsetLeft - el.offsetLeft;
    // Only when it's (partly) out of sight or under an edge arrow (FADE_PX, where there's more that
    // way): centre it.
    const edgeL = el.scrollLeft > 4 ? FADE_PX : 0;
    const edgeR = el.scrollLeft + el.clientWidth < el.scrollWidth - 4 ? FADE_PX : 0;
    if (left < el.scrollLeft + edgeL || left + on.offsetWidth > el.scrollLeft + el.clientWidth - edgeR) el.scrollLeft = left - (el.clientWidth - on.offsetWidth) / 2;
  }, [current]);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const check = () => setMore({ left: el.scrollLeft > 4, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4 });
    check();
    el.addEventListener("scroll", check, { passive: true });
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => {
      el.removeEventListener("scroll", check);
      ro.disconnect();
    };
  }, []);
  return (
    <div className={cn("relative -mx-4 md:mx-0", className)} data-scroll-row data-more-left={more.left || undefined} data-more-right={more.right || undefined}>
      <div ref={ref} role={role === "navigation" ? undefined : role} aria-label={label} className="flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] md:flex-wrap md:overflow-visible md:px-0 md:pb-0">
        {children}
      </div>
      {/* Phones: on each side that has more to see, a fade and a round arrow (tap it to scroll). The
          chips are white like the page, so a fade alone can't be seen — the arrow is the visible sign.
          At either end it goes away, so the first / last tab is never covered. */}
      {(["left", "right"] as const).map((side) =>
        more[side] ? (
          <span key={side} data-scroll-fade={side} className={cn("pointer-events-none absolute inset-y-0 flex w-16 items-center md:hidden", side === "left" ? "left-0 justify-start bg-gradient-to-r" : "right-0 justify-end bg-gradient-to-l", "from-background via-background/90 to-transparent")}>
            <button
              type="button"
              tabIndex={-1}
              aria-label={side === "left" ? "Scroll back" : "More — scroll on"}
              onClick={() => ref.current?.scrollBy({ left: (side === "left" ? -0.7 : 0.7) * (ref.current?.clientWidth ?? 300), behavior: "smooth" })}
              className="pointer-events-auto flex size-11 items-center justify-center"
            >
              <span className="flex size-7 items-center justify-center rounded-full border bg-card text-muted-foreground shadow-md">
                {side === "left" ? <ChevronLeft className="size-4" aria-hidden /> : <ChevronRight className="size-4" aria-hidden />}
              </span>
            </button>
          </span>
        ) : null,
      )}
    </div>
  );
}

export type ViewTab = { key: string; label: string; count?: number | null; href?: string; /** Without the search and filters (shown on hover / to screen readers when filtering). */ total?: number | null };

/**
 * Saved views as tabs, each with the number of rows it opens. With a search or filters on, the numbers
 * are what matches — and a line above says so (Prompt 15B), so a smaller number never looks like data went missing.
 */
export function ViewTabs({ label, tabs, current, onPick, filtered = false }: { label: string; tabs: ViewTab[]; current: string; onPick?: (key: string) => void; filtered?: boolean }) {
  const strip = (
    <ScrollRow label={label} role="tablist" current={current}>
      {tabs.map((t) => {
        const on = t.key === current;
        const cls = cn(
          "inline-flex h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-sm font-medium lg:h-9 md:px-4",
          on ? "border-primary bg-primary text-primary-foreground" : "bg-card text-muted-foreground hover:bg-accent hover:text-foreground",
        );
        const inner = (
          <>
            {t.label}
            {t.count != null && (
              <span
                className={cn("rounded-full px-1.5 text-xs tabular-nums", on ? "bg-primary-foreground/20" : "bg-muted", filtered && "italic")}
                title={filtered ? (t.total != null ? `${t.count} of ${t.total} match your search and filters` : "Matching your search and filters") : undefined}
              >
                {t.count}
                {filtered && <span className="sr-only">{t.total != null ? ` of ${t.total}` : ""} matching</span>}
              </span>
            )}
          </>
        );
        return t.href && !onPick ? (
          <Link key={t.key} href={t.href} role="tab" aria-selected={on} data-view={t.key} data-count={t.count ?? undefined} className={cls}>
            {inner}
          </Link>
        ) : (
          <button key={t.key} type="button" role="tab" aria-selected={on} data-view={t.key} data-count={t.count ?? undefined} onClick={() => onPick?.(t.key)} className={cls}>
            {inner}
          </button>
        );
      })}
    </ScrollRow>
  );
  if (!filtered) return strip;
  return (
    <div className="grid min-w-0 gap-1" data-tabs-filtered>
      {strip}
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Filter className="size-3.5 shrink-0" aria-hidden /> Tab numbers count only what matches your search and filters.
      </p>
    </div>
  );
}

/** Chips and Clear all don't take focus: otherwise the search box hands over its text as it loses
 *  focus — mid-click — which moved the button away (no click) or raced the change. */
const keepFocus = (e: React.MouseEvent) => e.preventDefault();

export type FilterChip = { key: string; label: string; onRemove: () => void };

/**
 * The search box every list uses (Prompt 15B): a magnifier, the text, and — once something is typed — a
 * full 44px × to clear it. The × keeps focus in the box, so typing can carry on.
 */
export function SearchBox({ value, onChange, onBlur, onClear, placeholder, label, title, enterKeyHint }: { value: string; onChange: (v: string) => void; onBlur?: () => void; onClear: () => void; placeholder: string; label: string; title?: string; enterKeyHint?: "search" }) {
  return (
    <div className="relative">
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
      <Input value={value} onChange={(e) => onChange(e.target.value)} onBlur={onBlur} placeholder={placeholder} title={title} aria-label={label} className="pl-9 pr-11" enterKeyHint={enterKeyHint} data-search-box />
      {value && (
        <button type="button" onMouseDown={keepFocus} onClick={onClear} aria-label="Clear search" title="Clear search" className="absolute right-0 top-0 flex size-11 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground" data-search-clear>
          <X className="size-4" aria-hidden />
        </button>
      )}
    </div>
  );
}

/** How many rows, and every filter that's on — each removable. Never hidden, phones included. */
export function ActiveFilters({ count, noun, chips, onClearAll, extra, pending = false }: { count: number; noun: string; chips: FilterChip[]; onClearAll?: () => void; extra?: React.ReactNode; /** The list is catching up with a change: say so (the count is the old one until it arrives). */ pending?: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm" data-active-filters data-result-count={pending ? undefined : count} role="status" aria-live="polite">
      {pending ? (
        <span className="inline-flex items-center gap-1.5 font-medium text-muted-foreground" data-list-loading>
          <Loader2 className="size-4 animate-spin" aria-hidden /> Updating…
        </span>
      ) : (
        <span className="font-medium" data-result-text>
          {count} {noun}
        </span>
      )}
      {chips.map((c) => (
        <button
          key={c.key}
          type="button"
          onMouseDown={keepFocus}
          onClick={c.onRemove}
          data-filter-chip={c.key}
          aria-label={`Remove filter: ${c.label}`}
          className="hit-44 inline-flex h-11 items-center gap-1 rounded-full border border-primary/40 bg-primary/5 pl-3 pr-2 text-sm font-medium text-primary hover:bg-primary/10 lg:h-9"
        >
          {c.label} <X className="size-4" aria-hidden />
        </button>
      ))}
      {chips.length > 0 && onClearAll && (
        <button type="button" onMouseDown={keepFocus} onClick={onClearAll} className="hit-44 inline-flex h-11 shrink-0 items-center whitespace-nowrap px-2 text-sm text-muted-foreground underline-offset-2 hover:underline lg:h-9" data-clear-filters>
          Clear all
        </button>
      )}
      {extra && <span className="ml-auto flex items-center gap-2">{extra}</span>}
    </div>
  );
}

/**
 * Search, then the filters. Phones: one row (search + a Filters button with how many are on); the
 * choices open under it. Computers: everything in one line.
 */
export function FilterBar({ search, activeCount, children, end }: { search?: React.ReactNode; activeCount: number; children: React.ReactNode; /** Always in the top row (e.g. Cards / List). */ end?: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  // Clear all (nothing on any more) folds the panel away again.
  const before = useRef(activeCount);
  useEffect(() => {
    if (activeCount === 0 && before.current > 0) setOpen(false);
    before.current = activeCount;
  }, [activeCount]);
  return (
    <div className="grid gap-2">
      <div className="flex items-center gap-2 md:flex-wrap">
        {search && <div className="min-w-0 flex-1 md:max-w-sm">{search}</div>}
        <Button type="button" variant="outline" className={cn("shrink-0 md:hidden", !search && "w-full")} aria-expanded={open} onClick={() => setOpen((o) => !o)} data-filters-button>
          <SlidersHorizontal aria-hidden /> Filters{activeCount > 0 && <span className="rounded-full bg-primary px-1.5 text-xs text-primary-foreground">{activeCount}</span>}
        </Button>
        <div className="hidden flex-wrap items-center gap-2 md:flex" data-filters-inline>
          {children}
        </div>
        {end && <div className="shrink-0 md:ml-auto">{end}</div>}
      </div>
      {open && (
        <div className="grid gap-2 rounded-xl border bg-card p-3 md:hidden" data-filters-panel>
          {children}
        </div>
      )}
    </div>
  );
}

export function SortSelect<K extends string>({ value, options, onChange, className }: { value: K; options: Option<K>[]; onChange: (k: K) => void; className?: string }) {
  return (
    <label className={cn("relative block md:w-60", className)}>
      <span className="sr-only">Sort</span>
      <ArrowDownUp className="pointer-events-none absolute left-3 top-1/2 z-10 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
      <NativeSelect value={value} onChange={(e) => onChange(e.target.value as K)} className="pl-9" data-sort>
        {options.map((o) => (
          <option key={o.key} value={o.key}>
            Sort: {o.label}
          </option>
        ))}
      </NativeSelect>
    </label>
  );
}

/** A labelled select for the Filters row (an empty value = no filter). */
export function FilterSelect({ label, value, onChange, all, options, className }: { label: string; value: string; onChange: (v: string) => void; all: string; options: { value: string; label: string }[]; className?: string }) {
  return (
    <NativeSelect aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className={cn("md:w-48", className)} data-filter={label}>
      <option value="">{all}</option>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </NativeSelect>
  );
}

/** Computers: download what's listed (or selected) as a spreadsheet. */
export function ExportButton({ filename, rows, label = "Export" }: { filename: string; rows: () => (string | number | null | undefined)[][]; label?: string }) {
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="hidden md:inline-flex"
      data-export
      onClick={() => {
        const blob = new Blob(["\ufeff" + toCsv(rows())], { type: "text/csv;charset=utf-8" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = filename;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      }}
    >
      <Download aria-hidden /> {label}
    </Button>
  );
}

/** Computers: what to do with the ticked rows — stays in view at the bottom of the screen while you scroll. */
export function BulkBar({ count, noun, onClear, children }: { count: number; noun: string; onClear: () => void; children: React.ReactNode }) {
  if (!count) return null;
  return (
    <div className="sticky bottom-4 z-30 hidden flex-wrap items-center gap-2 rounded-xl border bg-card p-2 pl-4 shadow-lg md:flex" role="toolbar" aria-label={`Change the ${noun} you ticked`} data-bulk-bar>
      <span className="text-sm font-semibold" data-selected-count={count}>
        {count} selected
      </span>
      {children}
      <Button type="button" variant="ghost" size="sm" className="ml-auto" onClick={onClear}>
        Clear selection
      </Button>
    </div>
  );
}
