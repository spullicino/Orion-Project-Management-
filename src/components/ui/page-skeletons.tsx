import { LoadingArea, Skeleton } from "@/components/ui/skeleton";

/**
 * Layout-matched loading shapes (Prompt 15): the same header, chips, rows and columns the page will
 * have, so nothing jumps when it arrives — and a "Loading …" pill so it never reads as "no records".
 */

const range = (n: number) => Array.from({ length: n }, (_, i) => i);

/** Title, a line of description, and the primary button on the right. */
function Header({ button = true, wide = false }: { button?: boolean; wide?: boolean }) {
  return (
    <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
      <div className="grid gap-2">
        <Skeleton className="h-8 w-44" />
        <Skeleton className={wide ? "h-4 w-[28rem] max-w-[80vw]" : "h-4 w-64 max-w-[70vw]"} />
      </div>
      {button && <Skeleton className="h-11 w-36 rounded-lg" />}
    </div>
  );
}

function Chips({ n = 4 }: { n?: number }) {
  return (
    <div className="mb-4 flex gap-2 overflow-hidden">
      {range(n).map((i) => (
        <Skeleton key={i} className="h-11 w-24 shrink-0 rounded-full md:h-9" />
      ))}
    </div>
  );
}

/** A list row: title + metadata line on the left, a status pill and an action on the right. */
function Row() {
  return (
    <div className="flex items-center gap-3 p-4">
      <div className="grid min-w-0 flex-1 gap-2">
        <Skeleton className="h-4 w-3/5" />
        <Skeleton className="h-3.5 w-2/5" />
      </div>
      <Skeleton className="hidden h-6 w-20 rounded-full sm:block" />
      <Skeleton className="h-11 w-20 md:h-9" />
    </div>
  );
}

function Rows({ n = 6 }: { n?: number }) {
  return (
    <div className="divide-y overflow-hidden rounded-xl border bg-card">
      {range(n).map((i) => (
        <Row key={i} />
      ))}
    </div>
  );
}

/** Aftersales → Tickets: tabs, search and filters, then the table (cards on phones). */
export function TicketsSkeleton() {
  return (
    <LoadingArea label="Loading tickets" kind="tickets">
      <Header />
      <Chips n={5} />
      <div className="mb-4 flex gap-2">
        <Skeleton className="h-11 flex-1 md:max-w-sm" />
        <Skeleton className="h-11 w-28" />
      </div>
      <div className="hidden overflow-hidden rounded-xl border bg-card md:block">
        <div className="grid grid-cols-[6rem_1fr_10rem_8rem_8rem] gap-4 border-b bg-muted/40 px-4 py-3">
          {range(5).map((i) => (
            <Skeleton key={i} className="h-3.5" />
          ))}
        </div>
        {range(8).map((i) => (
          <div key={i} className="grid grid-cols-[6rem_1fr_10rem_8rem_8rem] items-center gap-4 border-b px-4 py-3 last:border-0">
            <Skeleton className="h-4" />
            <div className="grid gap-1.5">
              <Skeleton className="h-4 w-4/5" />
              <Skeleton className="h-3.5 w-1/2" />
            </div>
            <Skeleton className="h-4" />
            <Skeleton className="h-6 rounded-full" />
            <Skeleton className="h-4" />
          </div>
        ))}
      </div>
      <div className="md:hidden">
        <Rows n={5} />
      </div>
    </LoadingArea>
  );
}

/** A ticket, visit or plan: header with status, the facts, then the conversation. */
export function DetailSkeleton({ label = "Loading" }: { label?: string }) {
  return (
    <LoadingArea label={label} kind="detail">
      <div className="mb-5 grid gap-2">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-8 w-80 max-w-full" />
        <div className="flex gap-2">
          <Skeleton className="h-6 w-24 rounded-full" />
          <Skeleton className="h-6 w-20 rounded-full" />
        </div>
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="grid gap-3">
          {range(4).map((i) => (
            <Skeleton key={i} className="h-20" />
          ))}
        </div>
        <Skeleton className="hidden h-64 lg:block" />
      </div>
    </LoadingArea>
  );
}

/** Aftersales → Maintenance: filters and the plans table. */
export function TableSkeleton({ label, kind, cols = 5 }: { label: string; kind: string; cols?: number }) {
  return (
    <LoadingArea label={label} kind={kind}>
      <Header />
      <Chips />
      <div className="overflow-hidden rounded-xl border bg-card">
        {range(8).map((i) => (
          <div key={i} className="grid items-center gap-4 border-b px-4 py-3 last:border-0" style={{ gridTemplateColumns: `minmax(0,2fr) repeat(${cols - 1}, minmax(0,1fr))` }}>
            {range(cols).map((j) => (
              <Skeleton key={j} className={j === 0 ? "h-4 w-4/5" : "h-4"} />
            ))}
          </div>
        ))}
      </div>
    </LoadingArea>
  );
}

/** My Tasks: the two tabs, then groups (Overdue, Today, …) of task rows. */
export function MyTasksSkeleton() {
  return (
    <LoadingArea label="Loading your tasks" kind="my-tasks">
      <Header wide />
      <div className="mb-4 flex gap-1 rounded-lg border bg-card p-1 md:w-max">
        <Skeleton className="h-11 w-32 md:h-10" />
        <Skeleton className="h-11 w-28 md:h-10" />
      </div>
      <Chips n={3} />
      {range(2).map((g) => (
        <div key={g} className="mb-5 grid gap-2">
          <Skeleton className="h-4 w-28" />
          <Rows n={g ? 2 : 4} />
        </div>
      ))}
    </LoadingArea>
  );
}

/** Schedule: view switch, then the week grid with the rail (computers) or Today / Tomorrow (phones). */
export function ScheduleSkeleton() {
  return (
    <LoadingArea label="Loading the schedule" kind="schedule">
      <Header />
      <div className="mb-4 flex flex-wrap gap-2">
        <Skeleton className="h-11 w-72 max-w-full md:h-10" />
        <Skeleton className="h-11 w-40 md:h-10" />
      </div>
      <div className="hidden gap-4 md:grid md:grid-cols-[minmax(0,1fr)_17rem]">
        <div className="grid grid-cols-7 gap-px overflow-hidden rounded-xl border bg-border">
          {range(7).map((d) => (
            <div key={d} className="grid content-start gap-2 bg-card p-2">
              <Skeleton className="h-4 w-12" />
              {range(d % 3 === 0 ? 3 : 2).map((i) => (
                <Skeleton key={i} className="h-16" />
              ))}
            </div>
          ))}
        </div>
        <div className="grid content-start gap-2">
          <Skeleton className="h-5 w-32" />
          {range(4).map((i) => (
            <Skeleton key={i} className="h-14" />
          ))}
        </div>
      </div>
      <div className="grid gap-4 md:hidden">
        {range(2).map((d) => (
          <div key={d} className="grid gap-2">
            <Skeleton className="h-4 w-32" />
            {range(3).map((i) => (
              <Skeleton key={i} className="h-16" />
            ))}
          </div>
        ))}
      </div>
    </LoadingArea>
  );
}

/** Material requests: chips, then request cards (number, items, status, project). */
export function MaterialsSkeleton() {
  return (
    <LoadingArea label="Loading material requests" kind="materials">
      <Header />
      <Chips n={5} />
      <div className="grid gap-3">
        {range(5).map((i) => (
          <div key={i} className="grid gap-2 rounded-xl border bg-card p-4">
            <div className="flex items-center justify-between gap-3">
              <Skeleton className="h-4 w-48" />
              <Skeleton className="h-6 w-24 rounded-full" />
            </div>
            <Skeleton className="h-3.5 w-3/4" />
            <Skeleton className="h-3.5 w-1/3" />
          </div>
        ))}
      </div>
    </LoadingArea>
  );
}

/** Products (managers): the buttons, search and category, then one row per product with Edit / Retire. */
export function ProductsSkeleton() {
  return (
    <LoadingArea label="Loading products" kind="products">
      <Header button={false} />
      <div className="mb-4 flex flex-wrap gap-2">
        <Skeleton className="h-11 w-36" />
        <Skeleton className="h-11 w-44" />
        <Skeleton className="h-11 w-40" />
      </div>
      <div className="mb-4 flex flex-wrap gap-2">
        <Skeleton className="h-11 min-w-56 flex-1" />
        <Skeleton className="h-11 w-48" />
        <Skeleton className="h-11 w-32" />
      </div>
      <div className="divide-y overflow-hidden rounded-xl border bg-card">
        {range(10).map((i) => (
          <div key={i} className="flex items-center gap-3 px-3 py-2">
            <div className="grid flex-1 gap-1.5">
              <Skeleton className="h-4 w-1/2" />
              <Skeleton className="h-3 w-1/4" />
            </div>
            <Skeleton className="size-11 sm:w-20" />
            <Skeleton className="size-11 sm:w-24" />
          </div>
        ))}
      </div>
    </LoadingArea>
  );
}
