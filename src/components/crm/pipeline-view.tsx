"use client";

import { ArrowRight, Building2, Download, FileUp, Gavel, Loader2, Lock, Plus } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { moveStage } from "@/app/(app)/crm/opportunities/actions";
import { OpportunityDialog, type OpportunityFormLists } from "@/components/crm/opportunity-dialog";
import { Button } from "@/components/ui/button";
import { FilterChips } from "@/components/ui/filter-chips";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { maltaWhen } from "@/lib/crm";
import {
  OPEN_STAGES,
  STAGE_LABEL,
  STAGES,
  applyFilters,
  euro,
  forecast,
  nextActionState,
  nextStage,
  oppRef,
  whoFor,
  type Opportunity,
  type PipelineFilters,
  type Pricing,
  type Stage,
} from "@/lib/opportunities";
import { cn } from "@/lib/utils";


/** CRM → Pipeline: the board (open stages as columns; phones: one stage at a time) or the list, with the forecast. */
export function PipelineView({
  opportunities,
  pricing,
  customerNames,
  lists,
  filters,
  view,
  me,
  nowMs,
  canAdd,
  canExport,
  hasPricing,
  openNew,
  newClient,
}: {
  opportunities: Opportunity[];
  pricing: Record<string, Pricing>;
  customerNames: Record<string, string>;
  lists: OpportunityFormLists;
  filters: PipelineFilters;
  view: "board" | "list";
  me: string;
  nowMs: number;
  canAdd: boolean;
  canExport: boolean;
  hasPricing: boolean;
  openNew: boolean;
  newClient: string | null;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [adding, setAdding] = useState(openNew && canAdd);
  const [phoneStage, setPhoneStage] = useState<Stage>("lead");
  const [busy, setBusy] = useState<string | null>(null);
  const [q, setQ] = useState(filters.q ?? "");
  const names = useMemo(() => Object.fromEntries(lists.people.map((p) => [p.id, p.name])), [lists.people]);
  const shown = useMemo(() => applyFilters(opportunities, filters, me, customerNames), [opportunities, filters, me, customerNames]);
  const fc = useMemo(() => forecast(shown, pricing), [shown, pricing]);

  useEffect(() => {
    if (!openNew) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("new");
    url.searchParams.delete("client");
    window.history.replaceState(null, "", `${url.pathname}${url.search}`);
  }, [openNew]);

  const params = (over: Record<string, string | null>) => {
    const p = new URLSearchParams();
    const cur: Record<string, string | undefined> = { ...filters, view: view === "list" ? "list" : undefined };
    for (const [k, v] of Object.entries({ ...cur, ...over })) if (v) p.set(k, v);
    return p.toString();
  };
  const go = (over: Record<string, string | null>) => router.push(`${pathname}${params(over) ? `?${params(over)}` : ""}`);
  const activeFilters = Object.entries(filters).filter(([, v]) => v).length;

  const move = async (o: Opportunity, to: Stage) => {
    setBusy(o.id);
    const res = await moveStage({ id: o.id, stage: to });
    setBusy(null);
    if (!res.ok) return void toast.error(res.error);
    toast.success(`${oppRef(o.number)} → ${STAGE_LABEL[to]}`);
    router.refresh();
  };

  const card = (o: Opportunity) => {
    const p = pricing[o.id];
    const next = nextStage(o.stage);
    const na = nextActionState(o.next_action_at, nowMs);
    return (
      <li key={o.id} className="grid gap-2 rounded-xl border bg-card p-3" data-opportunity={o.id} data-stage={o.stage}>
        <Link href={`/crm/opportunities/${o.id}`} className="grid gap-0.5 hover:underline-offset-2">
          <span className="text-xs text-muted-foreground">{oppRef(o.number)}</span>
          <span className="break-words font-medium">{o.title}</span>
          <span className="truncate text-sm text-muted-foreground">{whoFor(o, o.customer_id ? customerNames[o.customer_id] : null)}</span>
        </Link>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <span>{o.owner_id ? (names[o.owner_id] ?? "—") : "No owner"}</span>
          {o.expected_close && <span>Close {new Date(`${o.expected_close}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</span>}
          <span>{o.probability}%</span>
          {p?.value != null ? (
            <span className="font-medium text-foreground" data-value>
              {euro(p.value)}
            </span>
          ) : hasPricing ? null : (
            <span className="inline-flex items-center gap-1" title="You don't have a pricing grant for this">
              <Lock className="size-3" aria-hidden /> Value hidden
            </span>
          )}
        </div>
        {o.next_action && (
          <p className={cn("text-xs", na === "overdue" ? "font-medium text-destructive" : "text-muted-foreground")}>
            {na === "overdue" ? "Overdue · " : ""}
            {o.next_action}
            {o.next_action_at ? ` · ${maltaWhen(o.next_action_at)}` : ""}
          </p>
        )}
        {canAdd && next && (
          <Button size="sm" variant="outline" className="justify-self-start" disabled={busy === o.id} onClick={() => move(o, next)} aria-label={`Move ${oppRef(o.number)} to ${STAGE_LABEL[next]}`}>
            {busy === o.id ? <Loader2 className="animate-spin" aria-hidden /> : <ArrowRight aria-hidden />} {STAGE_LABEL[next]}
          </Button>
        )}
        {canAdd && o.stage === "negotiation" && (
          <Button size="sm" variant="outline" className="justify-self-start" asChild>
            <Link href={`/crm/opportunities/${o.id}?close=1`}>Won or lost…</Link>
          </Button>
        )}
      </li>
    );
  };

  return (
    <div className="grid gap-4">
      {/* The forecast: only values this person may see */}
      <section aria-label="Forecast" className="grid grid-cols-2 gap-2 lg:grid-cols-4" data-forecast>
        {[
          { k: "open", label: "Open pipeline", v: euro(fc.open), hint: "excl. VAT" },
          { k: "weighted", label: "Weighted forecast", v: euro(fc.weighted), hint: "value × probability" },
          { k: "won", label: "Won", v: euro(fc.won), hint: "in this view" },
          { k: "count", label: "Opportunities", v: String(fc.count), hint: fc.hidden ? `${fc.hidden} without a value you can see` : "all values shown" },
        ].map((m) => (
          <div key={m.k} className="rounded-xl border bg-card p-3" data-forecast-metric={m.k}>
            <div className="text-xs text-muted-foreground">{m.label}</div>
            <div className="text-lg font-semibold">{m.v}</div>
            <div className="text-xs text-muted-foreground">{m.hint}</div>
          </div>
        ))}
      </section>

      {/* Filters */}
      <div className="grid gap-2 rounded-xl border bg-card p-3" data-pipeline-filters>
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-6">
          <form
            className="col-span-2"
            onSubmit={(e) => {
              e.preventDefault();
              go({ q: q.trim() || null });
            }}
          >
            <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} onBlur={() => q !== (filters.q ?? "") && go({ q: q.trim() || null })} placeholder="Search title, client, OPP-12" aria-label="Search opportunities" />
          </form>
          <NativeSelect aria-label="Owner" value={filters.owner ?? ""} onChange={(e) => go({ owner: e.target.value || null })}>
            <option value="">Any owner</option>
            <option value="me">Mine</option>
            {lists.people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </NativeSelect>
          {/* 24E: no team filter until teams exist (Admin → Access rights). */}
          {lists.teams.length > 0 && (
            <NativeSelect aria-label="Team" value={filters.team ?? ""} onChange={(e) => go({ team: e.target.value || null })}>
              <option value="">Any team</option>
              {lists.teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </NativeSelect>
          )}
          <NativeSelect aria-label="Category" value={filters.category ?? ""} onChange={(e) => go({ category: e.target.value || null })}>
            <option value="">Any category</option>
            {lists.categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </NativeSelect>
          <NativeSelect aria-label="Stage" value={filters.stage ?? ""} onChange={(e) => go({ stage: e.target.value || null })}>
            <option value="">Any stage</option>
            <option value="open">Open</option>
            <option value="closed">Won or lost</option>
            {STAGES.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="grid gap-1 text-xs font-medium text-muted-foreground">
            Close from
            <Input type="date" value={filters.from ?? ""} onChange={(e) => go({ from: e.target.value || null })} className="w-40" />
          </label>
          <label className="grid gap-1 text-xs font-medium text-muted-foreground">
            to
            <Input type="date" value={filters.to ?? ""} onChange={(e) => go({ to: e.target.value || null })} className="w-40" />
          </label>
          {activeFilters > 0 && (
            <Button variant="ghost" onClick={() => router.push(view === "list" ? `${pathname}?view=list` : pathname)}>
              Clear filters
            </Button>
          )}
          <div className="ml-auto flex flex-wrap gap-2">
            <FilterChips
              label="Show as"
              options={[
                { value: "board", label: "Board" },
                { value: "list", label: "List" },
              ]}
              value={view}
              onChange={(v) => go({ view: v === "list" ? "list" : null })}
            />
            {canExport &&
              (shown.length > 0 ? (
                <Button variant="outline" asChild>
                  <a href={`/api/crm/opportunities/export?${params({ view: null })}`} download data-export>
                    <Download aria-hidden /> Export
                  </a>
                </Button>
              ) : (
                <Button variant="outline" disabled title="Nothing to export in this view" data-export="empty">
                  <Download aria-hidden /> Export
                </Button>
              ))}
            {canAdd && (
              <Button onClick={() => setAdding(true)}>
                <Plus aria-hidden /> New opportunity
              </Button>
            )}
          </div>
        </div>
      </div>

      {shown.length === 0 && opportunities.length === 0 && canAdd && (
        // 24E: an empty Pipeline says where opportunities come from.
        <section className="grid gap-3 rounded-xl border border-dashed bg-card p-4" data-pipeline-starter>
          <div>
            <h2 className="font-semibold">Start your pipeline</h2>
            <p className="text-sm text-muted-foreground">Opportunities come from accepted tenders, enquiries from clients, and lists you already keep.</p>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <Button variant="outline" asChild className="h-auto min-h-11 justify-start py-2">
              <Link href="/tenders?view=decide">
                <Gavel aria-hidden /> Review tenders
              </Link>
            </Button>
            <Button variant="outline" asChild className="h-auto min-h-11 justify-start py-2">
              <Link href="/clients?new=1">
                <Building2 aria-hidden /> Add a client
              </Link>
            </Button>
            <Button className="h-auto min-h-11 justify-start py-2" onClick={() => setAdding(true)}>
              <Plus aria-hidden /> New opportunity
            </Button>
            <Button variant="outline" asChild className="h-auto min-h-11 justify-start py-2">
              <Link href="/tenders/import">
                <FileUp aria-hidden /> Import a tender list
              </Link>
            </Button>
          </div>
        </section>
      )}
      {shown.length === 0 && !(opportunities.length === 0 && canAdd) && (
        <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">{opportunities.length ? "Nothing matches these filters." : "No opportunities you can see yet."}</p>
      )}

      {shown.length > 0 && view === "board" && (
        <>
          {/* Phones: one stage at a time (no sideways scrolling) */}
          <div className="grid gap-3 md:hidden">
            <FilterChips
              label="Stage"
              options={[...OPEN_STAGES, "won", "lost"].map((s) => ({ value: s, label: `${STAGE_LABEL[s as Stage]} (${fc.byStage[s as Stage].count})` }))}
              value={phoneStage}
              onChange={(v) => setPhoneStage((v as Stage) ?? "lead")}
            />
            <ul className="grid gap-2">{shown.filter((o) => o.stage === phoneStage).map(card)}</ul>
          </div>
          {/* Computers: the open stages side by side; won and lost below */}
          <div className="hidden gap-3 md:grid md:grid-cols-5" data-board>
            {OPEN_STAGES.map((s) => (
              <section key={s} className="grid content-start gap-2 rounded-xl bg-muted/50 p-2" data-board-column={s}>
                <h2 className="flex items-baseline justify-between px-1 text-sm font-semibold">
                  <span>
                    {STAGE_LABEL[s]} <span className="font-normal text-muted-foreground">{fc.byStage[s].count}</span>
                  </span>
                  {fc.byStage[s].value > 0 && <span className="text-xs font-normal text-muted-foreground">{euro(fc.byStage[s].value)}</span>}
                </h2>
                <ul className="grid gap-2">{shown.filter((o) => o.stage === s).map(card)}</ul>
              </section>
            ))}
          </div>
          <div className="hidden gap-3 md:grid md:grid-cols-2">
            {(["won", "lost"] as Stage[]).map((s) => (
              <Link key={s} href={`${pathname}?${params({ stage: s, view: "list" })}`} className="flex items-center justify-between rounded-xl border bg-card p-3 hover:bg-accent/50">
                <span className="font-medium">
                  {STAGE_LABEL[s]} <span className="font-normal text-muted-foreground">{fc.byStage[s].count}</span>
                </span>
                <span className="text-sm text-muted-foreground">{fc.byStage[s].value > 0 ? euro(fc.byStage[s].value) : "See the list"}</span>
              </Link>
            ))}
          </div>
        </>
      )}

      {shown.length > 0 && view === "list" && (
        <div className="@container">
          <ul className="grid divide-y overflow-hidden rounded-xl border bg-card" data-pipeline-list>
            <li aria-hidden className="hidden bg-muted/60 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground @[52rem]:grid @[52rem]:grid-cols-[minmax(0,2.2fr)_minmax(0,1.4fr)_7rem_minmax(0,1fr)_6rem_7rem] @[52rem]:gap-3">
              <span>Opportunity</span>
              <span>Client</span>
              <span>Stage</span>
              <span>Owner</span>
              <span>Close</span>
              <span className="text-right">Value</span>
            </li>
            {shown.map((o) => (
              <li key={o.id} data-opportunity={o.id} data-stage={o.stage}>
                <Link
                  href={`/crm/opportunities/${o.id}`}
                  className="grid min-h-11 gap-1 p-3 hover:bg-accent/50 md:px-4 @[52rem]:grid-cols-[minmax(0,2.2fr)_minmax(0,1.4fr)_7rem_minmax(0,1fr)_6rem_7rem] @[52rem]:items-center @[52rem]:gap-3"
                >
                  <span className="min-w-0">
                    <span className="text-xs text-muted-foreground">{oppRef(o.number)} </span>
                    <span className="break-words font-medium">{o.title}</span>
                  </span>
                  <span className="truncate text-sm text-muted-foreground">{whoFor(o, o.customer_id ? customerNames[o.customer_id] : null)}</span>
                  <span className="text-sm">
                    {STAGE_LABEL[o.stage]} · {o.probability}%
                  </span>
                  <span className="truncate text-sm text-muted-foreground">{o.owner_id ? (names[o.owner_id] ?? "—") : "—"}</span>
                  <span className="text-sm text-muted-foreground">{o.expected_close ?? "—"}</span>
                  <span className="text-sm font-medium @[52rem]:text-right">{pricing[o.id]?.value != null ? euro(pricing[o.id].value) : <span className="font-normal text-muted-foreground">—</span>}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}

      {adding && (
        <OpportunityDialog
          opp={null}
          lists={lists}
          me={me}
          initialClient={newClient}
          onClose={() => setAdding(false)}
        />
      )}
    </div>
  );
}

