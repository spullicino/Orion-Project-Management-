"use client";

import { NEW_TICKET_EVENT } from "@/components/aftersales/new-ticket-dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadingArea, Skeleton } from "@/components/ui/skeleton";
import { Globe, Inbox, Mail, Plus, Search, SearchX, UserRound, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { updateTickets } from "@/app/(app)/aftersales/actions";
import { ActiveFilters, BulkBar, ExportButton, FilterBar, FilterSelect, sortChip, SortSelect, useSearchText, useServerUrlState, ViewTabs, type FilterChip } from "@/components/lists/list-controls";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { useConfirm } from "@/components/ui/confirm";
import { slaInfo, TICKET_PRIORITIES, TICKET_PRIORITY, TICKET_STATUS, TICKET_VIEWS, ticketRef, type TicketView } from "@/lib/aftersales";
import { pick, plural, QUICK_TICKET_STATUSES, TICKET_SORTS, type TicketSort } from "@/lib/list-views";
import { cn } from "@/lib/utils";
import type { AsLookups, TicketRow } from "@/types/aftersales";
import type { TicketChange } from "@/lib/validation/aftersales";
import { PriorityPill, SlaPill, StatusPill } from "./pills";
import { when } from "./ticket-list";

type Quick = TicketChange["patch"];
const quickStatus = (s: string): s is (typeof QUICK_TICKET_STATUSES)[number] => (QUICK_TICKET_STATUSES as readonly string[]).includes(s);
/** Bulk changes this big ask first (smaller ones just offer Undo). */
export const CONFIRM_FROM = 10;

/**
 * The Tickets list: saved views with numbers, filters you can see and remove, sorting, and (computers)
 * ticking tickets to assign / re-prioritise / change status together, or changing one in its row.
 */
export function TicketsBrowser({
  tickets,
  view,
  counts,
  lookups,
  meId,
  nowMs,
  empty,
}: {
  tickets: TicketRow[];
  view: TicketView;
  counts: Partial<Record<TicketView, number | null>>;
  lookups: Pick<AsLookups, "people" | "categories" | "customers">;
  meId: string;
  nowMs: number;
  empty: { title: string; why: string };
}) {
  const router = useRouter();
  const [params, set, pending] = useServerUrlState();
  const shownView = pick(TICKET_VIEWS.map((v) => ({ key: v.value, label: v.label })), params.get("view"), "open");
  const sort = pick(TICKET_SORTS, params.get("sort"), "updated") as TicketSort;
  const search = useSearchText(params.get("q") ?? "", (v) => set({ q: v }));
  const { confirm, dialog } = useConfirm();

  // --- filters you can see (and remove)
  const name = (list: { id: string; name: string }[], id: string | null) => list.find((x) => x.id === id)?.name ?? "…";
  const chips: FilterChip[] = [];
  if (params.get("q")) chips.push({ key: "q", label: `“${params.get("q")}”`, onRemove: () => search.clear() });
  if (params.get("category")) chips.push({ key: "category", label: `Category: ${name(lookups.categories, params.get("category"))}`, onRemove: () => set({ category: null }) });
  if (params.get("priority")) chips.push({ key: "priority", label: `Priority: ${TICKET_PRIORITY[params.get("priority") as keyof typeof TICKET_PRIORITY]?.label ?? "?"}`, onRemove: () => set({ priority: null }) });
  if (params.get("customer")) chips.push({ key: "customer", label: `Customer: ${name(lookups.customers, params.get("customer"))}`, onRemove: () => set({ customer: null }) });
  const who = params.get("who");
  if (who) chips.push({ key: "who", label: who === "none" ? "Nobody assigned" : who === meId ? "Assigned to me" : `Assigned to ${name(lookups.people, who)}`, onRemove: () => set({ who: null }) });
  chips.push(...sortChip(TICKET_SORTS, sort, "updated", () => set({ sort: null })));
  const filtersOn = chips.filter((c) => c.key !== "sort").length;

  // --- views: the main ones, plus the one opened from Today when it's an extra
  const tabs = TICKET_VIEWS.filter((v) => !v.extra || v.value === shownView).map((v) => ({ key: v.value, label: v.label, count: counts[v.value] ?? null }));

  // --- changes made here show at once, until the server's list replaces them
  const [edits, setEdits] = useState<Record<string, Quick>>({});
  // eslint-disable-next-line react-hooks/set-state-in-effect -- fresh rows from the server replace ours
  useEffect(() => setEdits({}), [tickets]);
  const rows = useMemo(() => tickets.map((t) => ({ ...t, ...edits[t.id], assignee: edits[t.id] && "assigned_to" in edits[t.id] ? (edits[t.id].assigned_to ? name(lookups.people, edits[t.id].assigned_to!) : null) : t.assignee }) as TicketRow), [tickets, edits]); // eslint-disable-line react-hooks/exhaustive-deps

  // --- ticking (computers)
  const [picked, setPicked] = useState<Set<string>>(new Set());
  // eslint-disable-next-line react-hooks/set-state-in-effect -- a different list: start again
  useEffect(() => setPicked(new Set()), [params.toString()]); // eslint-disable-line react-hooks/exhaustive-deps
  const visibleIds = rows.map((t) => t.id);
  const allPicked = visibleIds.length > 0 && visibleIds.every((id) => picked.has(id));
  const toggle = (id: string) =>
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const [saving, startSave] = useTransition();
  /** Change tickets; offer Undo with each ticket's old values. */
  const change = (ids: string[], patch: Quick, what: string) =>
    startSave(async () => {
      const before = rows.filter((t) => ids.includes(t.id));
      const undo: TicketChange[] = before.map((t) => ({ id: t.id, patch: Object.fromEntries(Object.keys(patch).map((k) => [k, k === "status" ? (quickStatus(t.status) ? t.status : undefined) : t[k as keyof TicketRow]])) as Quick })).filter((u) => Object.values(u.patch).every((v) => v !== undefined));
      setEdits((e) => ({ ...e, ...Object.fromEntries(ids.map((id) => [id, { ...e[id], ...patch }])) }));
      const res = await updateTickets(ids.map((id) => ({ id, patch })));
      if (!res.ok) {
        setEdits((e) => Object.fromEntries(Object.entries(e).filter(([id]) => !ids.includes(id))));
        toast.error(res.error);
        return;
      }
      setPicked(new Set());
      const { changed, failed } = res.data!;
      toast.success(`${what} — ${plural(changed, "ticket")}${failed ? ` (${failed} couldn't be changed)` : ""}`, {
        duration: 8000,
        action: undo.length
          ? {
              label: "Undo",
              onClick: async () => {
                const back = await updateTickets(undo);
                if (back.ok) toast.success("Put back as it was");
                else toast.error(back.error);
                router.refresh();
              },
            }
          : undefined,
      });
    });
  // Resolved / closed tickets are never changed from the list (reopen them on the ticket) — they're left out, and said so.
  const pickedRows = rows.filter((t) => picked.has(t.id));
  const closedPicked = pickedRows.filter((t) => !quickStatus(t.status));
  const bulk = async (patch: Quick, what: string) => {
    const ids = pickedRows.filter((t) => quickStatus(t.status)).map((t) => t.id);
    const skipped = closedPicked.length ? ` ${plural(closedPicked.length, "resolved or closed ticket")} will be left as ${closedPicked.length === 1 ? "it is" : "they are"}.` : "";
    if (!ids.length) return void toast.info(`Resolved and closed tickets can't be changed from the list — reopen them on the ticket.`);
    if ((ids.length >= CONFIRM_FROM || closedPicked.length > 0) && !(await confirm(`${what} — ${plural(ids.length, "ticket")}?`, { body: `Each ticket keeps its history, and you can Undo straight after.${skipped}`, confirmLabel: `Change ${plural(ids.length, "ticket")}`, tone: "safe" }))) return;
    change(ids, patch, what);
  };
  const personName = (id: string | null) => (id === null ? "Nobody" : id === meId ? "you" : name(lookups.people, id));

  const people = lookups.people.map((p) => ({ value: p.id, label: p.id === meId ? `${p.name} (me)` : p.name }));
  const csv = (list: TicketRow[]) => () => [
    ["Ticket", "Subject", "Status", "Priority", "Client", "Site", "Category", "Assigned to", "Created", "Updated", "Due"],
    ...list.map((t) => [ticketRef(t.number), t.subject, TICKET_STATUS[t.status].label, TICKET_PRIORITY[t.priority].label, t.customer, t.site, t.category, t.assignee ?? "", t.created_at.slice(0, 16).replace("T", " "), t.updated_at.slice(0, 16).replace("T", " "), slaInfo(t, nowMs)?.label ?? ""]),
  ];

  return (
    <div className="grid gap-3">
      {dialog}
      <ViewTabs label="Which tickets" tabs={tabs} current={shownView} onPick={(k) => set({ view: k === "open" ? null : k })} />
      <FilterBar
        activeCount={chips.length}
        search={
          <form
            className="relative"
            role="search"
            onSubmit={(e) => {
              e.preventDefault();
              search.flush();
            }}
          >
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input value={search.text} onChange={(e) => search.change(e.target.value)} onBlur={search.flush} placeholder="Search tickets" title="OGT number, subject, customer or site" aria-label="Search tickets (OGT number, subject, customer or site)" className="pl-9" enterKeyHint="search" />
          </form>
        }
      >
        <SortSelect value={sort} options={TICKET_SORTS} onChange={(k) => set({ sort: k === "updated" ? null : k })} />
        <FilterSelect label="Assigned to" all="Anyone" value={who ?? ""} onChange={(v) => set({ who: v || null })} options={[{ value: meId, label: "Me" }, { value: "none", label: "Nobody yet" }, ...people.filter((p) => p.value !== meId)]} />
        <FilterSelect label="Category" all="All categories" value={params.get("category") ?? ""} onChange={(v) => set({ category: v || null })} options={lookups.categories.map((c) => ({ value: c.id, label: c.name }))} />
        <FilterSelect label="Priority" all="All priorities" value={params.get("priority") ?? ""} onChange={(v) => set({ priority: v || null })} options={TICKET_PRIORITIES.map((p) => ({ value: p, label: TICKET_PRIORITY[p].label }))} />
      </FilterBar>
      <ActiveFilters
        pending={pending}
        count={rows.length}
        noun={rows.length === 1 ? "ticket" : rows.length >= 300 ? "tickets (the first 300 — narrow it down)" : "tickets"}
        chips={chips}
        onClearAll={() => {
          search.reset();
          set({ q: null, category: null, priority: null, customer: null, who: null, sort: null });
        }}
        extra={rows.length > 0 && <ExportButton filename={`tickets-${shownView}.csv`} rows={csv(rows)} label={`Export ${rows.length}`} />}
      />

      <div aria-busy={pending} className={cn("grid gap-3 transition-opacity", pending && "pointer-events-none opacity-50")} data-ticket-list>
        {!rows.length ? (
          shownView !== view ? (
            // Still loading the tab you chose: say so (never an empty-looking box).
            <LoadingArea label="Loading tickets" kind="tickets-tab">
              <Skeleton className="h-40" />
            </LoadingArea>
          ) : filtersOn ? (
            <EmptyState
              kind="filtered"
              icon={SearchX}
              title="No tickets match these filters"
              description={`${filtersOn === 1 ? "1 filter is" : `${filtersOn} filters are`} on in “${TICKET_VIEWS.find((v) => v.value === view)?.label ?? "this list"}”. Clear them to see every ticket here.`}
              action={{ label: "Clear filters", icon: X, onClick: () => (search.reset(), set({ q: null, category: null, priority: null, customer: null, who: null })) }}
            />
          ) : (
            <EmptyState
              icon={Inbox}
              title={empty.title}
              description={empty.why}
              action={
                view === "mine"
                  ? { label: "See unassigned tickets", href: "/aftersales?view=unassigned" }
                  : view === "open" || view === "all" || view === "done"
                    ? { label: "New ticket", icon: Plus, onClick: () => window.dispatchEvent(new Event(NEW_TICKET_EVENT)) }
                    : { label: "See open tickets", href: "/aftersales" }
              }
              secondaryAction={view === "mine" || (view !== "open" && view !== "all" && view !== "done") ? { label: "New ticket", icon: Plus, onClick: () => window.dispatchEvent(new Event(NEW_TICKET_EVENT)) } : undefined}
            />
          )
        ) : (
          <ul className="grid divide-y overflow-hidden rounded-xl border bg-card">
            <li className="hidden items-center gap-3 bg-muted/40 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground md:flex">
              {/* A 44px box around each tick box: easy to hit, even in gloves (Prompt 15). */}
              <label className="-my-2 -ml-3 flex size-11 shrink-0 cursor-pointer items-center justify-center">
                <input type="checkbox" className="size-5 accent-primary" checked={allPicked} onChange={() => setPicked(allPicked ? new Set() : new Set(visibleIds))} aria-label={allPicked ? "Untick all" : `Tick all ${rows.length}`} data-pick-all />
              </label>
              <span className="flex-1">Ticket</span>
              <span className="w-40">Status</span>
              <span className="w-28">Priority</span>
              <span className="w-44">Assigned to</span>
            </li>
            {rows.map((t) => (
              <li key={t.id} className={cn("md:flex md:items-center md:gap-3 md:pl-4 md:pr-3", picked.has(t.id) && "bg-primary/5")} data-ticket-row={t.number}>
                <label className="-ml-3 hidden size-11 shrink-0 cursor-pointer items-center justify-center md:flex">
                  <input type="checkbox" className="size-5 accent-primary" checked={picked.has(t.id)} onChange={() => toggle(t.id)} aria-label={`Tick ${ticketRef(t.number)}`} data-pick={t.number} />
                </label>
                <Link href={`/aftersales/tickets/${t.number}`} className="grid min-w-0 flex-1 gap-1 p-3 hover:bg-accent/50 md:px-1">
                  <span className="flex min-w-0 items-start gap-2">
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs font-semibold text-muted-foreground">
                        {ticketRef(t.number)}
                        {t.category && ` · ${t.category}`}
                      </span>
                      <span className="block break-words font-medium">{t.subject}</span>
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground">{sort === "oldest" || sort === "newest" ? `Opened ${when(t.created_at)}` : when(t.updated_at)}</span>
                  </span>
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                    <span className="md:hidden">
                      <StatusPill status={t.status} />
                    </span>
                    <span className="md:hidden">
                      <PriorityPill priority={t.priority} hideNormal />
                    </span>
                    <SlaPill info={slaInfo(t, nowMs)} />
                    {t.source === "email" && <Mail className="size-4 text-muted-foreground" aria-label="From an email" />}
                    {t.source === "portal" && <Globe className="size-4 text-muted-foreground" aria-label="From the portal" />}
                    <span className="min-w-0 truncate text-muted-foreground">{[t.customer, t.site].filter(Boolean).join(" · ") || "No client yet"}</span>
                    <span className="ml-auto inline-flex items-center gap-1 text-xs text-muted-foreground md:hidden">
                      <UserRound className="size-3.5" aria-hidden /> {t.assignee ?? "Not assigned"}
                    </span>
                  </span>
                </Link>
                {/* Computers: change it right here (the same rules as on the ticket). */}
                <div className="hidden shrink-0 items-center gap-3 md:flex">
                  {quickStatus(t.status) ? (
                    <NativeSelect className="h-9 w-40 text-sm" aria-label={`Status of ${ticketRef(t.number)}`} value={t.status} disabled={saving} onChange={(e) => change([t.id], { status: e.target.value as Quick["status"] }, `Status: ${TICKET_STATUS[e.target.value as keyof typeof TICKET_STATUS].label}`)} data-inline="status">
                      {QUICK_TICKET_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {TICKET_STATUS[s].label}
                        </option>
                      ))}
                    </NativeSelect>
                  ) : (
                    <span className="w-40" title="Reopen it on the ticket" data-readonly="status">
                      <StatusPill status={t.status} />
                    </span>
                  )}
                  {!quickStatus(t.status) ? (
                    <>
                      <span className="w-28 text-sm" data-readonly="priority">{TICKET_PRIORITY[t.priority].label}</span>
                      <span className="w-44 truncate text-sm text-muted-foreground" data-readonly="assignee">{t.assignee ?? "Nobody"}</span>
                    </>
                  ) : (
                  <>
                  <NativeSelect className="h-9 w-28 text-sm" aria-label={`Priority of ${ticketRef(t.number)}`} value={t.priority} disabled={saving} onChange={(e) => change([t.id], { priority: e.target.value as Quick["priority"] }, `Priority: ${TICKET_PRIORITY[e.target.value as keyof typeof TICKET_PRIORITY].label}`)} data-inline="priority">
                    {TICKET_PRIORITIES.map((p) => (
                      <option key={p} value={p}>
                        {TICKET_PRIORITY[p].label}
                      </option>
                    ))}
                  </NativeSelect>
                  <NativeSelect className="h-9 w-44 text-sm" aria-label={`Who has ${ticketRef(t.number)}`} value={t.assigned_to ?? ""} disabled={saving} onChange={(e) => change([t.id], { assigned_to: e.target.value || null }, `Given to ${personName(e.target.value || null)}`)} data-inline="assignee">
                    <option value="">Nobody yet</option>
                    {people.map((p) => (
                      <option key={p.value} value={p.value}>
                        {p.label}
                      </option>
                    ))}
                  </NativeSelect>
                  </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      <BulkBar count={picked.size} noun="tickets" onClear={() => setPicked(new Set())}>
        {closedPicked.length > 0 && (
          <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium" data-closed-picked={closedPicked.length}>
            {closedPicked.length} resolved / closed — won&apos;t change
          </span>
        )}
        <NativeSelect className="h-9 w-48 text-sm" aria-label="Assign the ticked tickets to" value="" disabled={saving} onChange={(e) => e.target.value && void bulk({ assigned_to: e.target.value === "none" ? null : e.target.value }, `Given to ${personName(e.target.value === "none" ? null : e.target.value)}`)} data-bulk="assign">
          <option value="">Assign to…</option>
          <option value={meId}>Me</option>
          {people
            .filter((p) => p.value !== meId)
            .map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          <option value="none">Nobody (unassign)</option>
        </NativeSelect>
        <NativeSelect className="h-9 w-44 text-sm" aria-label="Change the status of the ticked tickets" value="" disabled={saving} onChange={(e) => e.target.value && void bulk({ status: e.target.value as Quick["status"] }, `Status: ${TICKET_STATUS[e.target.value as keyof typeof TICKET_STATUS].label}`)} data-bulk="status">
          <option value="">Change status…</option>
          {QUICK_TICKET_STATUSES.map((s) => (
            <option key={s} value={s}>
              {TICKET_STATUS[s].label}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect className="h-9 w-40 text-sm" aria-label="Change the priority of the ticked tickets" value="" disabled={saving} onChange={(e) => e.target.value && void bulk({ priority: e.target.value as Quick["priority"] }, `Priority: ${TICKET_PRIORITY[e.target.value as keyof typeof TICKET_PRIORITY].label}`)} data-bulk="priority">
          <option value="">Priority…</option>
          {TICKET_PRIORITIES.map((p) => (
            <option key={p} value={p}>
              {TICKET_PRIORITY[p].label}
            </option>
          ))}
        </NativeSelect>
        <ExportButton filename="tickets-selected.csv" rows={csv(rows.filter((t) => picked.has(t.id)))} label="Export" />
        <span className="hidden text-xs text-muted-foreground xl:inline">Resolve and close on each ticket (the customer is emailed).</span>
      </BulkBar>
    </div>
  );
}
