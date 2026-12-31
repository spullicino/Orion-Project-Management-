"use client";

import { ArrowDown, ArrowUp, BarChart3, CalendarDays, CalendarPlus, ChevronLeft, ChevronRight, List, Plus, SearchX, Wrench, X } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { noMatch } from "@/lib/empty-copy";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { ticketRef } from "@/lib/aftersales";
import { DUE_GROUPS, MAINT_KIND, MAINT_KINDS, dueGroup, planGroup, dueLabel, monthGrid, occurrences, repeatLabel, type DueGroup } from "@/lib/maintenance";
import { cn, formatDate } from "@/lib/utils";
import { ActiveFilters, ExportButton, FilterBar, SearchBox, FilterSelect, sortChip, SortSelect, useSearchText, useUrlState, ViewTabs, type FilterChip } from "@/components/lists/list-controls";
import { everyMonths, inMaintView, MAINT_SORTS, MAINT_VIEWS, maintSortOptions, pick, pickMaintView, type MaintSort } from "@/lib/list-views";
import { bookHref, MAINT_COLUMNS, sortMaintTable, type MaintSortKey } from "@/lib/aftersales-model";
import { MAINT_DUE_KIND, TONE } from "@/lib/status";
import type { AsLookups, MaintListItem } from "@/types/aftersales";
import { MaintPlanDialog, type PlanPreset } from "./maint-plan-dialog";
import { SetDateButton } from "./maint-set-date";

const pill = "inline-flex h-6 shrink-0 items-center gap-1 rounded-full px-2 text-xs font-semibold";
const DUE_TONE = Object.fromEntries(Object.entries(MAINT_DUE_KIND).map(([k, v]) => [k, TONE[v]])) as Record<DueGroup, string>;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export function KindPill({ kind, className }: { kind: MaintListItem["kind"]; className?: string }) {
  return (
    <span className={cn(pill, MAINT_KIND[kind].tone, className)}>
      <span aria-hidden>{MAINT_KIND[kind].emoji}</span> {MAINT_KIND[kind].short}
    </span>
  );
}

export function MaintenanceView({
  plans,
  lookups,
  projects,
  canManage,
  canBook = false,
  meId,
  today,
  preset,
}: {
  plans: MaintListItem[];
  lookups: AsLookups;
  projects: { id: string; name: string }[];
  canManage: boolean;
  /** Technicians and up with Aftersales: Book visit on each plan (opens the Schedule's booking form). */
  canBook?: boolean;
  meId: string;
  today: string;
  preset: PlanPreset | null;
}) {
  const [mode, setMode] = useState<"list" | "calendar">("list");
  // Saved view (?show= — Today's links open one), search, type, person and sort live in the address.
  const [params, setUrl] = useUrlState();
  const view = pickMaintView(params.get("show"));
  const sort = pick(MAINT_SORTS, params.get("sort"), "due");
  const dir = params.get("dir") === "desc" ? "desc" : "asc";
  const sortOptions = maintSortOptions(dir);
  const q = params.get("q") ?? "";
  const search = useSearchText(q, (v) => setUrl({ q: v }));
  const kind = params.get("type") ?? "";
  const person = params.get("who") ?? "";
  const [showStopped, setShowStopped] = useState(false);
  const [adding, setAdding] = useState(!!preset && canManage);

  const filtered = useMemo(() => {
    // What's typed narrows at once (the address follows a moment later).
    const w = search.text.trim().toLowerCase();
    return plans.filter(
      (p) =>
        (!kind || p.kind === kind) &&
        (!person || (person === "me" ? p.assigned_to === meId : person === "none" ? !p.assigned_to : p.assigned_to === person)) &&
        (!w || p.title.toLowerCase().includes(w) || p.customer.name.toLowerCase().includes(w) || (p.site?.name ?? "").toLowerCase().includes(w) || (p.supplier ?? "").toLowerCase().includes(w)),
    );
  }, [plans, search.text, kind, person, meId]);
  const active = filtered.filter((p) => inMaintView(p, view, today));
  const stopped = filtered.filter((p) => p.status !== "active");
  const counts = Object.fromEntries(MAINT_VIEWS.map((v) => [v.key, filtered.filter((p) => inMaintView(p, v.key, today)).length]));
  const personLabel = person === "me" ? "Mine" : person === "none" ? "Not given to anyone" : (lookups.people.find((p) => p.id === person)?.name ?? "…");
  const chips: FilterChip[] = [
    ...(q ? [{ key: "q", label: `“${q}”`, onRemove: search.clear }] : []),
    ...(kind ? [{ key: "type", label: `Type: ${MAINT_KIND[kind as keyof typeof MAINT_KIND]?.label ?? kind}`, onRemove: () => setUrl({ type: null }) }] : []),
    ...(person ? [{ key: "who", label: personLabel, onRemove: () => setUrl({ who: null }) }] : []),
    // The chip and the dropdown say the direction too (a reversed column: "Client Z–A").
    ...sortChip(sortOptions, sort, "due", () => setUrl({ sort: null, dir: null }), dir === "desc"),
  ];

  const typed = search.text.trim();
  const otherFilters = chips.filter((c) => c.key !== "sort" && c.key !== "q").map((c) => c.label);
  const inViewTotal = plans.filter((p) => inMaintView(p, view, today)).length;
  const nm = noMatch({ noun: "plans", query: typed, filters: otherFilters, total: inViewTotal, list: MAINT_VIEWS.find((v) => v.key === view)?.label });
  const searching = !!typed || otherFilters.length > 0;
  const listEmpty = searching && !active.length ? (
    <EmptyState
      kind="filtered"
      icon={SearchX}
      title={nm.title}
      description={nm.description}
      action={{ label: nm.clearLabel, icon: X, onClick: () => (typed ? search.clear() : setUrl({ type: null, who: null })) }}
      secondaryAction={nm.alsoClearAll ? { label: "Clear all filters", onClick: () => (search.reset(), setUrl({ q: null, type: null, who: null })) } : undefined}
    />
  ) : (
    <EmptyState size="sm" icon={Wrench} title="No plans in this list" description="Other lists have plans — or add a new one." action={canManage ? { label: "New plan", icon: Plus, onClick: () => setAdding(true) } : undefined} />
  );

  const modeButtons = (["list", "calendar"] as const).map((m) => (
    <button
      key={m}
      type="button"
      aria-pressed={mode === m}
      onClick={() => setMode(m)}
      className={cn("flex h-10 flex-1 items-center justify-center gap-1.5 rounded-md px-3 text-sm font-medium", mode === m ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-accent")}
    >
      {m === "list" ? <List className="size-4" aria-hidden /> : <CalendarDays className="size-4" aria-hidden />}
      {m === "list" ? "List" : "Calendar"}
    </button>
  ));

  return (
    <>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight md:text-3xl">Maintenance</h1>
          <p className="mt-1 text-muted-foreground">Service visits, equipment and renewals for your clients — what&apos;s due and when.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" asChild>
            <Link href="/aftersales/maintenance/report">
              <BarChart3 aria-hidden /> Report
            </Link>
          </Button>
          {canManage && (
            <Button onClick={() => setAdding(true)}>
              <Plus aria-hidden /> New plan
            </Button>
          )}
        </div>
      </div>

      <div className="mb-4 grid gap-3">
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <ViewTabs label="Which plans" filtered={searching} tabs={MAINT_VIEWS.map((v) => ({ key: v.key, label: v.label, count: counts[v.key], total: plans.filter((p) => inMaintView(p, v.key, today)).length }))} current={view} onPick={(k) => setUrl({ show: k === "all" ? null : k })} />
          </div>
          <div className="hidden shrink-0 rounded-lg border p-0.5 md:flex" role="group" aria-label="View">
            {modeButtons}
          </div>
        </div>
        <FilterBar
          activeCount={chips.length}
          search={
            <SearchBox value={search.text} onChange={search.change} onBlur={search.flush} onClear={search.clear} placeholder="Search plans" title="Client, site, plan or supplier" label="Search plans" />
          }
        >
          {/* Wide enough for the longest name ("Due date · latest first") — never cut off. */}
          <SortSelect value={sort} options={sortOptions} onChange={(k) => setUrl({ sort: k === "due" ? null : k, dir: null })} className="md:w-80" />
          <FilterSelect label="Type" all="All types" value={kind} onChange={(v) => setUrl({ type: v || null })} options={MAINT_KINDS.map((k) => ({ value: k, label: MAINT_KIND[k].label }))} />
          <FilterSelect label="Person" all="Everyone" value={person} onChange={(v) => setUrl({ who: v || null })} options={[{ value: "me", label: "Mine" }, { value: "none", label: "Not given to anyone" }, ...lookups.people.map((p) => ({ value: p.id, label: p.name }))]} />
          <div className="flex rounded-lg border p-0.5 md:hidden" role="group" aria-label="View">
            {modeButtons}
          </div>
        </FilterBar>
        <ActiveFilters
          count={active.length}
          noun={active.length === 1 ? "plan" : "plans"}
          chips={chips}
          onClearAll={() => {
            search.reset();
            setUrl({ q: null, type: null, who: null, sort: null, dir: null });
          }}
          extra={
            active.length > 0 && (
              <ExportButton
                filename={`maintenance-${view}.csv`}
                label={`Export ${active.length}`}
                rows={() => [["Plan", "Type", "Client", "Site", "Next due", "Repeats", "Given to", "Supplier"], ...active.map((p) => [p.title, MAINT_KIND[p.kind].label, p.customer.name, p.site?.name, p.next_due ? p.due : "Date to confirm", repeatLabel(p.every_unit, p.every_count), p.assigned_name ?? "", p.supplier])]}
              />
            )
          }
        />
      </div>

      {!plans.length ? (
        <EmptyState
          icon={Wrench}
          title="No maintenance plans yet"
          description={canManage ? "A plan repeats on its own: a service visit, equipment (e.g. fire extinguishers) or a renewal (e.g. PBX subscription). Each one shows here when it's due." : "Administrators and managers add the plans. When one is due it shows here and on the Schedule."}
          action={canManage ? { label: "New plan", icon: Plus, onClick: () => setAdding(true) } : { label: "Open the Schedule", icon: CalendarDays, href: "/schedule" }}
        />
      ) : mode === "list" ? (
        <>
        {/* Computers: one sortable table (Due, Client & site, Frequency, Book visit). Phones: the cards below. */}
        <div className="hidden lg:block">
          <MaintTable
            empty={listEmpty}
            rows={active}
            today={today}
            sort={sort}
            dir={dir}
            canBook={canBook}
            back={`/aftersales/maintenance${params.toString() ? `?${params}` : ""}`}
            onSort={(k) => {
              const key: MaintSort = k === "client" ? "customer" : k;
              const nextDir = key === sort && dir === "asc" ? "desc" : "asc";
              setUrl({ sort: key === "due" && nextDir === "asc" ? null : key, dir: nextDir === "desc" ? "desc" : null });
            }}
          />
          {stopped.length > 0 && view === "all" && (
            <section className="mt-4">
              <Button variant="ghost" size="sm" onClick={() => setShowStopped((s) => !s)}>
                {showStopped ? "Hide" : "Show"} paused and ended plans ({stopped.length})
              </Button>
              {showStopped && <MaintTable rows={stopped} today={today} sort={sort} dir={dir} canBook={false} muted />}
            </section>
          )}
        </div>
        <div className="@container grid gap-6 lg:hidden">
          {sort !== "due" || dir === "desc" ? (
            active.length ? (
              <ul className="grid gap-2 @[56rem]:grid-cols-2 @[56rem]:gap-3 @[90rem]:grid-cols-3">
                {orderPlans(active, sort, dir).map((p) => (
                  <PlanRow key={p.id} p={p} today={today} canManage={canManage} />
                ))}
              </ul>
            ) : (
              listEmpty
            )
          ) : searching && !active.length ? (
            listEmpty
          ) : (
            DUE_GROUPS.filter((g) => view === "all" || (view === "upcoming" ? g.key === "soon" || g.key === "later" : g.key === view)).map((g) => {
              const rows = active.filter((p) => planGroup(p, today) === g.key);
              if (!rows.length && view === "all" && g.key !== "overdue" && g.key !== "month") return null;
              if (!rows.length && view === "upcoming") return null;
              return (
                <section key={g.key} aria-labelledby={`g-${g.key}`}>
                  <h2 id={`g-${g.key}`} className="mb-2 flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                    {g.label}
                    <span className={cn(pill, rows.length && (g.key === "overdue" || g.key === "undated") ? DUE_TONE[g.key] : "bg-muted text-muted-foreground")}>{rows.length}</span>
                  </h2>
                  {g.key === "undated" && rows.length > 0 && <p className="mb-2 text-sm text-muted-foreground">Waiting for the client to confirm a date. No reminders or jobs until a date is set.</p>}
                  {rows.length ? (
                    <ul className="grid gap-2 @[56rem]:grid-cols-2 @[56rem]:gap-3 @[90rem]:grid-cols-3">
                      {rows.map((p) => (
                        <PlanRow key={p.id} p={p} today={today} canManage={canManage} />
                      ))}
                    </ul>
                  ) : (
                    <p className="rounded-xl border border-dashed p-3 text-sm text-muted-foreground">{g.key === "overdue" ? "Nothing overdue 👍" : g.key === "undated" ? "Every plan has a date. 👍" : "Nothing due this month."}</p>
                  )}
                </section>
              );
            })
          )}
          {view === "upcoming" && !active.length && sort === "due" && !searching && <p className="rounded-xl border border-dashed p-3 text-sm text-muted-foreground">Nothing coming up.</p>}
          {stopped.length > 0 && view === "all" && (
            <section>
              <Button variant="ghost" size="sm" onClick={() => setShowStopped((s) => !s)}>
                {showStopped ? "Hide" : "Show"} paused and ended plans ({stopped.length})
              </Button>
              {showStopped && (
                <ul className="mt-2 grid gap-2 opacity-80 @[56rem]:grid-cols-2 @[56rem]:gap-3 @[90rem]:grid-cols-3">
                  {stopped.map((p) => (
                    <PlanRow key={p.id} p={p} today={today} />
                  ))}
                </ul>
              )}
            </section>
          )}
        </div>
        </>
      ) : (
        <MaintCalendar plans={active} today={today} />
      )}

      {adding && <MaintPlanDialog lookups={lookups} projects={projects} preset={preset ?? undefined} today={today} onClose={() => setAdding(false)} />}
    </>
  );
}

/** Plans in the chosen order (the same for the table and the phone cards; plans with no date stay last). */
function orderPlans(rows: MaintListItem[], sort: MaintSort, dir: "asc" | "desc") {
  const key: MaintSortKey = sort === "customer" ? "client" : sort;
  return sortMaintTable(
    rows.map((p) => ({ p, title: p.title, customer: p.customer.name, site: p.site?.name ?? null, due: p.next_due ? p.due : null, everyMonths: everyMonths(p) })),
    key,
    dir,
  ).map((r) => r.p);
}

/** The sort a table column stands for. */
const columnSort = (k: MaintSortKey): MaintSort => (k === "client" ? "customer" : k);

/**
 * Plans as a table on computers: click a column to sort (again to reverse). Overdue rows are marked;
 * Book visit opens the Schedule's booking form for that plan. Nothing about the plans changes here.
 */
function MaintTable({ rows, today, sort, dir, canBook, back, onSort, muted = false, empty }: { empty?: React.ReactNode; rows: MaintListItem[]; today: string; sort: MaintSort; dir: "asc" | "desc"; canBook: boolean; /** This list's address, for Cancel to come back to. */ back?: string; onSort?: (k: MaintSortKey) => void; muted?: boolean }) {
  const shown = orderPlans(rows, sort, dir).map((p) => ({ p, due: p.next_due ? p.due : null }));
  if (!rows.length) return <>{empty ?? <p className="rounded-xl border border-dashed p-3 text-sm text-muted-foreground">No plans in this list.</p>}</>;
  return (
    <div className={cn("overflow-hidden rounded-xl border bg-card", muted && "mt-2 opacity-80")}>
      {/* What the short column names mean (Prompt 15B). */}
      {!muted && (
        <p className="border-b px-3 py-2 text-xs text-muted-foreground" data-maint-legend>
          <b className="font-semibold text-foreground">Plan</b> = a job that repeats (a service visit, equipment service or renewal) ·{" "}
          <b className="font-semibold text-foreground">Due</b> = its next date ·{" "}
          <b className="font-semibold text-foreground">Given to</b> = who does it (“Not given to anyone” = choose someone on the plan).
        </p>
      )}
      <table className="w-full text-sm" data-maint-table>
        <thead className="bg-muted/60 text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          <tr>
            {MAINT_COLUMNS.map((c) => {
              const on = columnSort(c.key) === sort;
              return (
                <th key={c.key} scope="col" aria-sort={on ? (dir === "asc" ? "ascending" : "descending") : "none"} className="px-3 py-1">
                  {onSort ? (
                    <button type="button" onClick={() => onSort(c.key)} className={cn("inline-flex h-11 items-center gap-1 uppercase hover:text-foreground", on && "text-foreground")} data-maint-sort={c.key}>
                      {c.label}
                      {on && (dir === "asc" ? <ArrowUp className="size-3.5" aria-hidden /> : <ArrowDown className="size-3.5" aria-hidden />)}
                    </button>
                  ) : (
                    c.label
                  )}
                </th>
              );
            })}
            <th scope="col" className="px-3 py-1">Given to</th>
            <th scope="col" className="px-3 py-1 text-right">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {shown.map(({ p, due }) => {
            const g = dueGroup(due, today, p.remind_days);
            return (
              <tr key={p.id} className={cn("hover:bg-accent/40", p.status === "active" && g === "overdue" && "bg-red-50/60 dark:bg-red-950/20")} data-maint-row={p.id}>
                <td className="px-3 py-2">
                  <Link href={`/aftersales/maintenance/${p.id}`} className="flex min-h-11 items-center gap-2 font-medium hover:underline">
                    <KindPill kind={p.kind} />
                    <span className="min-w-0 break-words">{p.title}</span>
                  </Link>
                </td>
                <td className="px-3 py-2">
                  <span className="block break-words">{p.customer.name}</span>
                  {p.site && <span className="block break-words text-xs text-muted-foreground">{p.site.name}</span>}
                </td>
                <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">{repeatLabel(p.every_unit, p.every_count)}</td>
                <td className="whitespace-nowrap px-3 py-2">
                  {p.status === "active" ? (
                    <span className="grid justify-items-start gap-0.5">
                      <span className={cn(pill, DUE_TONE[g])}>{dueLabel(due, today)}</span>
                      {due && <span className="text-xs text-muted-foreground">{formatDate(due)}</span>}
                    </span>
                  ) : (
                    <span className={cn(pill, "bg-muted text-muted-foreground")}>{p.status === "paused" ? "Paused" : "Ended"}</span>
                  )}
                </td>
                <td className="px-3 py-2 text-muted-foreground">
                  {p.assigned_name ?? <span className="text-amber-800 dark:text-amber-300">Not given to anyone</span>}
                  {p.open_ticket && (
                    <Link href={`/aftersales/tickets/${p.open_ticket.number}`} className="block text-xs font-medium text-primary hover:underline">
                      Job {ticketRef(p.open_ticket.number)}
                    </Link>
                  )}
                </td>
                <td className="px-3 py-2 text-right">
                  {canBook && p.status === "active" && p.kind !== "renewal" ? (
                    <Button variant="outline" asChild>
                      <Link href={bookHref(p.id, due, today, back)} data-maint-book>
                        <CalendarPlus aria-hidden /> Book visit
                      </Link>
                    </Button>
                  ) : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function PlanRow({ p, today, canManage = false }: { p: MaintListItem; today: string; canManage?: boolean }) {
  const due = p.next_due ? p.due : null;
  const g = dueGroup(due, today, p.remind_days);
  const setDate = canManage && p.status === "active" && !p.next_due;
  return (
    <li className={cn(setDate && "relative")}>
      <Link href={`/aftersales/maintenance/${p.id}`} className="block h-full rounded-xl border bg-card p-3 hover:bg-accent/50">
        <div className="flex flex-wrap items-center gap-1.5">
          <KindPill kind={p.kind} />
          {p.status === "active" ? (
            <span className={cn(pill, DUE_TONE[g])}>{dueLabel(due, today)}</span>
          ) : (
            <span className={cn(pill, "bg-muted text-muted-foreground")}>{p.status === "paused" ? "Paused" : "Ended"}</span>
          )}
          {p.open_ticket && <span className={cn(pill, "bg-primary/10 text-primary")}>Job {ticketRef(p.open_ticket.number)}</span>}
        </div>
        <p className="mt-1.5 break-words font-medium">{p.title}</p>
        <p className="break-words text-sm text-muted-foreground">
          {p.customer.name}
          {p.site ? ` · ${p.site.name}` : ""}
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          {due ? formatDate(due) : "No date yet"} · {repeatLabel(p.every_unit, p.every_count)}
          {p.equipment_count > 0 && ` · ${p.equipment_count} item${p.equipment_count === 1 ? "" : "s"}`}
          {p.kind === "renewal" && p.supplier ? ` · ${p.supplier}` : ""}
          {` · ${p.assigned_name ?? "Not given to anyone"}`}
        </p>
        {setDate && <span className="block h-12" aria-hidden />}
      </Link>
      {setDate && <SetDateButton planId={p.id} title={p.title} today={today} className="absolute bottom-3 left-3" />}
    </li>
  );
}

function MaintCalendar({ plans, today }: { plans: MaintListItem[]; today: string }) {
  const [ym, setYm] = useState(() => ({ y: Number(today.slice(0, 4)), m: Number(today.slice(5, 7)) }));
  const days = monthGrid(ym.y, ym.m);
  const from = days[0];
  const to = days[days.length - 1];
  const byDay = useMemo(() => {
    const map = new Map<string, MaintListItem[]>();
    for (const p of plans) {
      if (!p.due) continue; // "Date to confirm" — not on the calendar until it has a date
      const dates = new Set(occurrences(p, from, to));
      if (p.due !== p.next_due && p.due >= from && p.due <= to) dates.add(p.due); // an equipment test date
      for (const d of dates) map.set(d, [...(map.get(d) ?? []), p]);
    }
    return map;
  }, [plans, from, to]);
  const monthKey = `${ym.y}-${String(ym.m).padStart(2, "0")}`;
  const listed = [...byDay.entries()].filter(([d]) => d.startsWith(monthKey)).sort(([a], [b]) => a.localeCompare(b));
  const move = (n: number) =>
    setYm(({ y, m }) => {
      const t = y * 12 + (m - 1) + n;
      return { y: Math.floor(t / 12), m: (t % 12) + 1 };
    });

  return (
    <div className="grid gap-4">
      <div className="flex items-center justify-between gap-2">
        <Button variant="outline" size="icon" className="md:w-auto md:px-3" onClick={() => move(-1)} aria-label="Previous month" title="Previous month">
          <ChevronLeft aria-hidden />
          <span className="hidden md:inline">Previous</span>
        </Button>
        <h2 className="text-lg font-semibold">
          {MONTHS[ym.m - 1]} {ym.y}
        </h2>
        <Button variant="outline" size="icon" className="md:w-auto md:px-3" onClick={() => move(1)} aria-label="Next month" title="Next month">
          <span className="hidden md:inline">Next</span>
          <ChevronRight aria-hidden />
        </Button>
      </div>
      <div className="grid grid-cols-7 overflow-hidden rounded-xl border text-xs">
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
          <div key={d} className="border-b bg-muted/50 p-1 text-center font-semibold text-muted-foreground">
            {d}
          </div>
        ))}
        {days.map((d) => {
          const items = byDay.get(d) ?? [];
          const inMonth = d.startsWith(monthKey);
          return (
            <div key={d} className={cn("min-h-14 border-b border-r p-1 md:min-h-24", !inMonth && "bg-muted/30 text-muted-foreground", d === today && "bg-primary/5")}>
              <div className={cn("mb-0.5 text-right", d === today && "font-bold text-primary")}>{Number(d.slice(8))}</div>
              {/* Phones: a dot per plan. Wider screens: the plan names. */}
              <div className="flex flex-wrap gap-0.5 md:hidden">
                {items.slice(0, 6).map((p, i) => (
                  <span key={p.id + i} className={cn("size-2 rounded-full", d < today ? "bg-red-600" : p.kind === "renewal" ? "bg-violet-600" : p.kind === "equipment" ? "bg-orange-500" : "bg-sky-600")} />
                ))}
              </div>
              <div className="hidden gap-0.5 md:grid">
                {items.slice(0, 3).map((p, i) => (
                  <Link key={p.id + i} href={`/aftersales/maintenance/${p.id}`} className={cn("truncate rounded px-1 py-0.5 hover:underline", MAINT_KIND[p.kind].tone)} title={`${p.title} — ${p.customer.name}`}>
                    {p.customer.name}
                  </Link>
                ))}
                {items.length > 3 && <span className="text-muted-foreground">+{items.length - 3} more</span>}
              </div>
            </div>
          );
        })}
      </div>
      <section aria-label="This month">
        {listed.length ? (
          <ul className="grid gap-2">
            {listed.map(([d, items]) => (
              <li key={d} className="grid gap-1">
                <p className={cn("text-sm font-semibold", d < today && "text-red-600")}>{formatDate(d)}</p>
                {items.map((p, i) => (
                  <Link key={p.id + i} href={`/aftersales/maintenance/${p.id}`} className="flex min-h-11 items-center gap-2 rounded-lg border bg-card px-3 py-2 hover:bg-accent/50">
                    <KindPill kind={p.kind} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{p.title}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {p.customer.name}
                        {p.site ? ` · ${p.site.name}` : ""} · {p.assigned_name ?? "Not given to anyone"}
                      </span>
                    </span>
                  </Link>
                ))}
              </li>
            ))}
          </ul>
        ) : (
          <p className="rounded-xl border border-dashed p-3 text-sm text-muted-foreground">Nothing due in {MONTHS[ym.m - 1]}.</p>
        )}
      </section>
    </div>
  );
}
