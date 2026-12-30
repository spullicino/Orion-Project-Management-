"use client";

import { cn } from "@/lib/utils";

export type ChipOption<T extends string> = { value: T; label: string; count?: number; disabled?: boolean };

/**
 * The next selection after tapping a chip (pure, so it can be tested).
 * Single: picks it (tapping the picked one again clears it only when `clearable`).
 * Multiple: adds or removes it, keeping the options' order.
 */
export function nextSelection<T extends string>(
  options: ChipOption<T>[],
  current: T | null | T[],
  tapped: T,
  multiple: boolean,
  clearable = false,
): T | null | T[] {
  if (multiple) {
    const set = new Set(Array.isArray(current) ? current : []);
    if (set.has(tapped)) set.delete(tapped);
    else set.add(tapped);
    return options.map((o) => o.value).filter((v) => set.has(v));
  }
  return current === tapped ? (clearable ? null : tapped) : tapped;
}

type Common<T extends string> = {
  options: ChipOption<T>[];
  /** What the chips filter, for screen readers, e.g. "Ticket status". */
  label: string;
  className?: string;
};
type Single<T extends string> = Common<T> & { multiple?: false; value: T | null; onChange: (v: T | null) => void; clearable?: boolean };
type Multi<T extends string> = Common<T> & { multiple: true; value: T[]; onChange: (v: T[]) => void; clearable?: never };

/**
 * A row of filter chips (e.g. Open · Mine · Overdue). Each chip is a toggle
 * button (aria-pressed), reachable with Tab. On phones the row scrolls sideways
 * and runs to the screen edges; on computers it wraps. 44 px tall on phones,
 * 36 px on computers.
 */
export function FilterChips<T extends string>(props: Single<T> | Multi<T>) {
  const { options, label, className } = props;
  const isOn = (v: T) => (props.multiple ? props.value.includes(v) : props.value === v);
  const tap = (v: T) => {
    const next = nextSelection(options, props.value, v, !!props.multiple, !props.multiple && !!props.clearable);
    if (props.multiple) props.onChange(next as T[]);
    else props.onChange(next as T | null);
  };
  return (
    <div
      role="group"
      aria-label={label}
      className={cn(
        // py-1 keeps the focus ring visible inside the scrolling row.
        "-mx-4 flex gap-2 overflow-x-auto overscroll-x-contain px-4 py-1 [scrollbar-width:none] md:mx-0 md:flex-wrap md:overflow-visible md:px-0",
        className,
      )}
    >
      {options.map((o) => {
        const on = isOn(o.value);
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={on}
            disabled={o.disabled}
            onClick={() => tap(o.value)}
            className={cn(
              "inline-flex h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-4 text-sm font-medium transition-colors md:h-9 md:px-3",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
              "disabled:cursor-not-allowed disabled:opacity-50",
              on ? "border-primary bg-primary text-primary-foreground" : "bg-card text-foreground hover:bg-accent",
            )}
          >
            {o.label}
            {o.count !== undefined && (
              <span
                className={cn(
                  "min-w-5 rounded-full px-1.5 text-center text-xs font-semibold tabular-nums",
                  on ? "bg-primary-foreground/20 text-primary-foreground" : "bg-muted text-muted-foreground",
                )}
              >
                {o.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
