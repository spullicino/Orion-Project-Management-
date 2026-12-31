"use client";

import { BarChart3, CalendarDays, ChevronLeft, ChevronRight, List, Plus, Search, Wrench } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ticketRef } from "@/lib/aftersales";
import { DUE_GROUPS, MAINT_KIND, MAINT_KINDS, dueGroup, planGroup, dueLabel, monthGrid, occurrences, repeatLabel, type DueGroup } from "@/lib/maintenance";
import { cn, formatDate } from "@/lib/utils";
import { ActiveFilters, ExportButton, FilterBar, FilterSelect, sortChip, SortSelect, useSearchText, useUrlState, ViewTabs, type FilterChip } from "@/components/lists/list-controls";
import { inMaintView, MAINT_SORTS, MAINT_VIEWS, pick, pickMaintView, sortMaint } from "@/lib/list-views";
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
  meId,
  today,
  preset,
}: {
  plans: MaintListItem[];
  lookups: AsLookups;
  projects: { id: string; name: string }[];
  canManage: boolean;
  meId: string;
  today: string;
  preset: PlanPreset | null;
}) {
  const [mode, setMode] = useState<"list" | "calendar">("list");
  // Saved view (?show= — Today's links open one), search, type, person and sort live in the address.
  const [params, setUrl] = useUrlState();
  const view = pickMaintView(params.get("show"));
  const sort = pick(MAINT_SORTS, params.get("sort"), "due");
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
    ...sortChip(MAINT_SORTS, sort, "due", () => setUrl({ sort: null })),
  ];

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
          <p className="mt-1 text-muted-foreground">Service visits, equipment and renewals for your customers — what&apos;s due and when.</p>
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
            <ViewTabs label="Which plans" tabs={MAINT_VIEWS.map((v) => ({ key: v.key, label: v.label, count: counts[v.key] }))} current={view} onPick={(k) => setUrl({ show: k === "all" ? null : k })} />
          </div>
          <div className="hidden shrink-0 rounded-lg border p-0.5 md:flex" role="group" aria-label="View">
            {modeButtons}
          </div>
        </div>
        <FilterBar
          activeCount={chips.length}
          search={
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input
                value={search.text}
                onChange={(e) => search.change(e.target.value)}
                onBlur={search.flush}
                placeholder="Search plans" title="Customer, site, plan or supplier"
                aria-label="Search plans"
                className="pl-9"
              />
            </div>
          }
        >
          <SortSelect value={sort} options={MAINT_SORTS} onChange={(k) => setUrl({ sort: k === "due" ? null : k })} />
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
            setUrl({ q: null, type: null, who: null, sort: null });
          }}
          extra={
            active.length > 0 && (
              <ExportButton
                filename={`maintenance-${view}.csv`}
                label={`Export ${active.length}`}
                rows={() => [["Plan", "Type", "Customer", "Site", "Next due", "Repeats", "Given to", "Supplier"], ...active.map((p) => [p.title, MAINT_KIND[p.kind].label, p.customer.name, p.site?.name, p.next_due ? p.due : "Date to confirm", repeatLabel(p.every_unit, p.every_count), p.assigned_name ?? "", p.supplier])]}
              />
            )
          }
        />
      </div>

      {!plans.length ? (
        <div className="rounded-xl border border-dashed p-8 text-center">
          <Wrench className="mx-auto mb-2 size-8 text-muted-foreground" aria-hidden />
          <p className="font-medium">No maintenance plans yet</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {canManage ? "Tap New plan to add a service visit, equipment (e.g. fire extinguishers) or a renewal (e.g. PBX subscription)." : "Administrators and managers add the plans."}
          </p>
        </div>
      ) : mode === "list" ? (
        // Computers: plan cards in 2 columns, 3 on very wide screens.
        <div className="@container grid gap-6">
          {sort !== "due" ? (
            active.length ? (
              <ul className="grid gap-2 @[56rem]:grid-cols-2 @[56rem]:gap-3 @[90rem]:grid-cols-3">
                {sortMaint(active, sort).map((p) => (
                  <PlanRow key={p.id} p={p} today={today} canManage={canManage} />
                ))}
              </ul>
            ) : (
              <p className="rounded-xl border border-dashed p-3 text-sm text-muted-foreground">No plans in this list.</p>
            )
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
          {view === "upcoming" && !active.length && sort === "due" && <p className="rounded-xl border border-dashed p-3 text-sm text-muted-foreground">Nothing coming up.</p>}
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
      ) : (
        <MaintCalendar plans={active} today={today} />
      )}

      {adding && <MaintPlanDialog lookups={lookups} projects={projects} preset={preset ?? undefined} today={today} onClose={() => setAdding(false)} />}
    </>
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
        <Button variant="outline" size="icon" onClick={() => move(-1)} aria-label="Previous month">
          <ChevronLeft aria-hidden />
        </Button>
        <h2 className="text-lg font-semibold">
          {MONTHS[ym.m - 1]} {ym.y}
        </h2>
        <Button variant="outline" size="icon" onClick={() => move(1)} aria-label="Next month">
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
