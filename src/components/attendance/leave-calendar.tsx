"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { cn } from "@/lib/utils";

export type CalendarEntry = { user_id: string; day: string; hours: number; status: "pending" | "approved"; type: string; color: string };

const monthFmt = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
const dayFmt = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const initials = (n: string) =>
  n
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");

/** Month of leave: approved (solid), waiting (striped), public holidays. Tap a day for the list. */
export function LeaveCalendar({
  month,
  today,
  entries,
  holidays,
  names,
  person,
  people,
}: {
  month: string; // YYYY-MM
  today: string;
  entries: CalendarEntry[];
  holidays: { day: string; name: string }[];
  names: Record<string, string>;
  person: string;
  people: { id: string; name: string }[] | null;
}) {
  const router = useRouter();
  const [selected, setSelected] = useState<string>(today.startsWith(month) ? today : `${month}-01`);
  const first = new Date(`${month}-01T12:00:00Z`);
  const lead = (first.getUTCDay() + 6) % 7;
  const daysIn = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  const cells: (string | null)[] = [...Array(lead).fill(null), ...Array.from({ length: daysIn }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`)];
  while (cells.length % 7) cells.push(null);
  const shift = (n: number) => {
    const d = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + n, 1));
    return d.toISOString().slice(0, 7);
  };
  const href = (m: string) => `/attendance/leave/calendar?month=${m}${person ? `&person=${person}` : ""}`;
  const byDay = new Map<string, CalendarEntry[]>();
  for (const e of entries) byDay.set(e.day, [...(byDay.get(e.day) ?? []), e]);
  const holiday = new Map(holidays.map((h) => [h.day, h.name]));
  const list = byDay.get(selected) ?? [];

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button asChild variant="outline" size="icon" aria-label="Previous month">
          <Link href={href(shift(-1))}>
            <ChevronLeft />
          </Link>
        </Button>
        <h2 className="min-w-40 text-center text-lg font-semibold">{monthFmt.format(first)}</h2>
        <Button asChild variant="outline" size="icon" aria-label="Next month">
          <Link href={href(shift(1))}>
            <ChevronRight />
          </Link>
        </Button>
        {!today.startsWith(month) && (
          <Button asChild variant="ghost">
            <Link href={href(today.slice(0, 7))}>Today</Link>
          </Button>
        )}
        {people && (
          <NativeSelect
            aria-label="Person"
            value={person}
            onChange={(e) => router.push(`/attendance/leave/calendar?month=${month}${e.target.value ? `&person=${e.target.value}` : ""}`)}
            className="ml-auto w-auto min-w-44"
          >
            <option value="">Everyone</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </NativeSelect>
        )}
      </div>

      <div className="grid grid-cols-7 gap-1 text-center text-xs font-medium text-muted-foreground">
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
          <div key={d}>{d}</div>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1">
        {cells.map((d, i) =>
          d ? (
            <button
              key={d}
              type="button"
              onClick={() => setSelected(d)}
              aria-pressed={selected === d}
              aria-label={`${dayFmt.format(new Date(`${d}T12:00:00Z`))}: ${(byDay.get(d) ?? []).length} on leave${holiday.has(d) ? `, ${holiday.get(d)}` : ""}`}
              className={cn(
                "flex min-h-16 flex-col items-stretch gap-0.5 rounded-lg border p-1 text-left sm:min-h-20",
                selected === d ? "border-primary ring-2 ring-primary/30" : "bg-card",
                holiday.has(d) && "bg-amber-500/10",
                i % 7 >= 5 && !holiday.has(d) && "bg-muted/50",
              )}
            >
              <span className={cn("text-xs font-semibold", d === today && "text-primary")}>{Number(d.slice(8))}</span>
              {holiday.has(d) && <span className="truncate text-[10px] leading-tight text-amber-800 dark:text-amber-200">Holiday</span>}
              <span className="flex flex-wrap gap-0.5">
                {(byDay.get(d) ?? []).slice(0, 4).map((e) => (
                  <span
                    key={e.user_id + e.type}
                    title={`${names[e.user_id] ?? ""} · ${e.type}${e.status === "pending" ? " (waiting)" : ""}`}
                    className="inline-flex h-4 min-w-4 items-center justify-center rounded px-0.5 text-[9px] font-bold text-white"
                    style={
                      e.status === "approved"
                        ? { background: e.color }
                        : { background: `repeating-linear-gradient(45deg, ${e.color}, ${e.color} 3px, ${e.color}99 3px, ${e.color}99 6px)` }
                    }
                  >
                    {initials(names[e.user_id] ?? "?")}
                  </span>
                ))}
                {(byDay.get(d) ?? []).length > 4 && <span className="text-[11px] font-medium text-muted-foreground">+{(byDay.get(d) ?? []).length - 4}</span>}
              </span>
            </button>
          ) : (
            <div key={`x${i}`} />
          ),
        )}
      </div>
      <p className="text-xs text-muted-foreground">Solid = approved · striped = waiting for approval · yellow = Malta public holiday.</p>

      <section className="rounded-xl border bg-card p-4">
        <h3 className="font-semibold">{dayFmt.format(new Date(`${selected}T12:00:00Z`))}</h3>
        {holiday.has(selected) && <p className="text-sm text-amber-800 dark:text-amber-200">Public holiday: {holiday.get(selected)}</p>}
        {list.length ? (
          <ul className="mt-2 grid gap-1.5">
            {list.map((e) => (
              <li key={e.user_id + e.type} className="flex items-center gap-2 text-sm">
                <span className="size-3 shrink-0 rounded-full" style={{ background: e.color }} aria-hidden />
                <span className="flex-1">
                  {names[e.user_id] ?? "Someone"} · {e.type} · {e.hours} h
                </span>
                {e.status === "pending" && <span className="text-xs text-amber-700 dark:text-amber-300">waiting</span>}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-sm text-muted-foreground">Nobody on leave.</p>
        )}
      </section>
    </div>
  );
}
