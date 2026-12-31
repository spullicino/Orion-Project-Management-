import { ChevronDown, ChevronRight, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { UserAvatar } from "@/components/ui/avatar";
import { Card } from "@/components/ui/card";
import type { AttentionRow, Tone, TodayView } from "@/lib/today";
import { VIEW_LABEL } from "@/lib/today";
import { cn, fullName } from "@/lib/utils";

const TONE_BAR: Record<Tone, string> = { bad: "bg-destructive", warn: "bg-amber-500", info: "bg-primary/60" };
const TONE_COUNT: Record<Tone, string> = {
  bad: "bg-destructive/10 text-destructive",
  warn: "bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200",
  info: "bg-muted text-foreground",
};

/** A Today section: a heading and its content, in the order the view lists them. */
export function Section({ id, title, icon: Icon, children, aside, className }: { id: string; title: string; icon: LucideIcon; children: React.ReactNode; aside?: React.ReactNode; className?: string }) {
  return (
    <section aria-labelledby={`today-${id}`} data-today-section={id} className={cn("min-w-0", className)}>
      <div className="mb-2 flex min-h-8 items-center gap-2">
        <Icon className="size-5 shrink-0 text-primary" aria-hidden />
        <h2 id={`today-${id}`} className="flex-1 text-base font-semibold">
          {title}
        </h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** "Nothing here" — one quiet line instead of a row of zeros. */
export function AllClear({ children }: { children: React.ReactNode }) {
  return <p className="rounded-xl border border-dashed bg-card/50 px-4 py-3 text-sm text-muted-foreground">{children}</p>;
}

/** Exceptions: one tappable row each, opening the list already filtered. Zero rows never reach here. */
export function AttentionList({ rows, empty, children, limit }: { rows: AttentionRow[]; empty: string; children?: React.ReactNode; limit?: number }) {
  if (!rows.length && !children) return <AllClear>{empty}</AllClear>;
  const shown = limit ? rows.slice(0, limit) : rows;
  const more = limit ? rows.slice(limit) : [];
  return (
    <Card className="overflow-hidden p-0">
      <ul className="divide-y">
        {shown.map((r) => (
          <AttentionItem key={r.key} r={r} />
        ))}
        {more.length > 0 && (
          <li>
            <details className="group" data-today-more={more.length}>
              <summary className="flex h-11 cursor-pointer list-none items-center gap-2 px-4 text-sm font-medium text-primary hover:bg-accent/40 [&::-webkit-details-marker]:hidden">
                <span className="group-open:hidden">Show {more.length} more</span>
                <span className="hidden group-open:inline">Show fewer</span>
                <ChevronDown className="size-4 transition-transform group-open:rotate-180" aria-hidden />
              </summary>
              <ul className="divide-y border-t">
                {more.map((r) => (
                  <AttentionItem key={r.key} r={r} />
                ))}
              </ul>
            </details>
          </li>
        )}
        {children}
      </ul>
    </Card>
  );
}

function AttentionItem({ r }: { r: AttentionRow }) {
  return (
          <li>
            <Link
              href={r.href}
              data-today-row={r.key}
              data-count={r.count}
              className="flex min-h-14 items-center gap-3 px-4 py-2.5 hover:bg-accent/40 focus-visible:bg-accent/40 focus-visible:outline-none"
            >
              <span className={cn("h-8 w-1 shrink-0 rounded-full", TONE_BAR[r.tone])} aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{r.label}</span>
                {r.detail && <span className="block truncate text-sm text-muted-foreground">{r.detail}</span>}
              </span>
              <span className={cn("inline-flex h-7 min-w-7 items-center justify-center rounded-full px-2 text-sm font-semibold tabular-nums", TONE_COUNT[r.tone])}>{r.count}</span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            </Link>
          </li>
  );
}

type Missing = { user_id: string; first_name: string | null; last_name: string | null; avatar_src?: string | null; projects: string[] };

/** "4 people haven't posted today's update" — one row, opened on tap; never a long list up front. */
export function NotPostedRow({ people }: { people: Missing[] }) {
  if (!people.length) return null;
  return (
    <li>
      <details className="group" data-today-row="not-posted" data-count={people.length}>
        <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-4 py-2.5 hover:bg-accent/40 [&::-webkit-details-marker]:hidden">
          <span className="h-8 w-1 shrink-0 rounded-full bg-amber-500" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="block font-medium">
              {people.length} {people.length === 1 ? "person hasn't" : "people haven't"} posted today&apos;s update
            </span>
            <span className="block truncate text-sm text-muted-foreground">Open to see who</span>
          </span>
          <span className={cn("inline-flex h-7 min-w-7 items-center justify-center rounded-full px-2 text-sm font-semibold tabular-nums", TONE_COUNT.warn)}>{people.length}</span>
          <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden />
        </summary>
        <ul className="grid gap-2 px-4 pb-3 pl-8">
          {people.map((p) => (
            <li key={p.user_id} className="flex min-w-0 items-center gap-2 text-sm">
              <UserAvatar person={p} src={p.avatar_src ?? null} size={28} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{fullName(p)}</span>
                <span className="block truncate text-xs text-muted-foreground">{p.projects.join(", ")}</span>
              </span>
            </li>
          ))}
        </ul>
        <Link href="/daily-update/team" className="mx-4 mb-3 flex h-11 items-center justify-center rounded-lg border text-sm font-medium hover:bg-accent">
          Open today&apos;s team updates
        </Link>
      </details>
    </li>
  );
}

export type Metric = { key: string; label: string; value: number; href: string };

/** Today's numbers, after the exceptions. Every tile opens its list; zeros stay quiet. */
export function MetricGrid({ items }: { items: Metric[] }) {
  if (!items.length) return null;
  return (
    // Wrapping cards that grow to fill their row: 5 numbers never leave an empty slot (Prompt 16B).
    <ul className="flex flex-wrap gap-2" data-metric-grid>
      {items.map((m) => (
        <li key={m.key} className="min-w-0 flex-1 basis-[calc(50%-0.25rem)] sm:basis-36">
          <Link
            href={m.href}
            data-today-metric={m.key}
            data-count={m.value}
            className="flex h-full min-h-16 flex-col justify-center rounded-xl border bg-card px-3 py-2 hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className={cn("text-xl font-bold tabular-nums", !m.value && "text-muted-foreground")}>{m.value}</span>
            <span className="text-xs font-medium text-muted-foreground">{m.label}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Switch between my day and the team views this person may see (?view=). */
export function ViewSwitch({ views, current }: { views: TodayView[]; current: TodayView }) {
  if (views.length < 2) return null;
  return (
    <nav aria-label="Today view" className="mb-5 inline-flex rounded-xl border bg-card p-1">
      {views.map((v) => (
        <Link
          key={v}
          href={`/home?view=${v}`}
          aria-current={v === current ? "page" : undefined}
          className={cn(
            "inline-flex h-11 items-center rounded-lg px-4 text-sm font-medium md:h-9",
            v === current ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-accent hover:text-foreground",
          )}
        >
          {VIEW_LABEL[v]}
        </Link>
      ))}
    </nav>
  );
}

/** A project's colour as a small upright tag and its name — the same on Today and Notifications. */
export function ProjectTag({ name, color, className }: { name: string; color: string; className?: string }) {
  return (
    <span className={cn("inline-flex min-w-0 items-center gap-1.5", className)} data-project-tag>
      <span className="h-3 w-1 shrink-0 rounded-sm" style={{ background: color }} data-marker="project" aria-hidden />
      <span className="truncate">{name}</span>
    </span>
  );
}

/** Sections with nothing in them, folded into one line at the end — they never push exceptions down. */
export function AllClearSummary({ items }: { items: { id: string; title: string; text: string }[] }) {
  if (!items.length) return null;
  return (
    <details className="group rounded-xl border border-dashed bg-card/50" data-today-clear={items.map((i) => i.id).join(" ")}>
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-4 py-2 text-sm text-muted-foreground [&::-webkit-details-marker]:hidden">
        <span className="font-medium text-foreground">All clear:</span>
        <span className="min-w-0 flex-1">{items.map((i) => i.title).join(" · ")}</span>
        <ChevronDown className="size-4 shrink-0 transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <ul className="grid gap-1 px-4 pb-3 text-sm text-muted-foreground">
        {items.map((i) => (
          <li key={i.id}>
            <span className="font-medium text-foreground">{i.title}</span> — {i.text}
          </li>
        ))}
      </ul>
    </details>
  );
}

/** Exception sections in two independent columns on computers: a long list never leaves a hole beside a short one. */
export function ExceptionColumns({ children }: { children: React.ReactNode }) {
  return <div className="gap-6 lg:columns-2 [&>section]:mb-6 [&>section]:break-inside-avoid">{children}</div>;
}
