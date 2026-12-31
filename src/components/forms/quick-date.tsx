"use client";

import { Input } from "@/components/ui/input";
import { todayISO } from "@/lib/board";
import { cn } from "@/lib/utils";

/** YYYY-MM-DD plus n days (calendar days; no time zone involved). */
export function addDaysISO(iso: string, n: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.toISOString().slice(0, 10);
}

/**
 * A date in one tap: Today / Tomorrow / No date (or the quick choices given), or pick another day.
 * `value` is "" for no date. Malta's day decides what "today" is.
 */
export function QuickDate({
  id,
  value,
  onChange,
  noneLabel = "No date",
  allowNone = true,
  min,
  label,
  ...aria
}: {
  id?: string;
  value: string;
  onChange: (v: string) => void;
  noneLabel?: string;
  allowNone?: boolean;
  min?: string;
  /** For the date box's accessible name, e.g. "Due date". */
  label: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
  "aria-required"?: boolean;
}) {
  const today = todayISO();
  const tomorrow = addDaysISO(today, 1);
  const chips: { v: string; label: string }[] = [{ v: today, label: "Today" }, { v: tomorrow, label: "Tomorrow" }, ...(allowNone ? [{ v: "", label: noneLabel }] : [])];
  const other = value && value !== today && value !== tomorrow;
  return (
    <div id={id} className="flex flex-wrap items-center gap-2" role="group" aria-label={label} aria-describedby={aria["aria-describedby"]} data-quick-date>
      {chips.map((c) => (
        <button
          key={c.label}
          type="button"
          aria-pressed={value === c.v}
          onClick={() => onChange(c.v)}
          className={cn("inline-flex h-11 items-center rounded-full border px-4 text-sm font-medium", value === c.v ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-accent")}
          data-quick={c.label}
        >
          {c.label}
        </button>
      ))}
      <Input
        type="date"
        value={other ? value : ""}
        min={min}
        onChange={(e) => onChange(e.target.value)}
        aria-label={`${label}: another day`}
        aria-invalid={aria["aria-invalid"]}
        className={cn("h-11 w-auto min-w-36 flex-1 sm:flex-none", other && "border-primary ring-1 ring-primary")}
      />
    </div>
  );
}
