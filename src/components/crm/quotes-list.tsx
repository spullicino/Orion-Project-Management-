"use client";

import { FileText, Plus, Search } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { FilterChips } from "@/components/ui/filter-chips";
import { Input } from "@/components/ui/input";
import type { QuoteListItem } from "@/lib/data/quotes";
import { oppRef } from "@/lib/opportunities";
import { DISPLAY_STATUS_LABEL, type DisplayStatus } from "@/lib/quote-send";
import { money, quoteMatches, quoteRef } from "@/lib/quotes";
import { cn } from "@/lib/utils";

type Show = "open" | "pending_approval" | "sent" | "answered" | "expired" | "withdrawn" | "all";
const ANSWERED = new Set<DisplayStatus>(["accepted", "declined", "changes_requested"]);

export function QuotesList({ quotes, me, canAdd }: { quotes: QuoteListItem[]; me: string; canAdd: boolean }) {
  const [show, setShow] = useState<Show>("open");
  const [mine, setMine] = useState(false);
  const [q, setQ] = useState("");
  const inShow = (x: QuoteListItem, s: Show) =>
    s === "all" ||
    (s === "open"
      ? x.display !== "withdrawn" && x.display !== "declined"
      : s === "sent"
        ? x.display === "sent" || x.display === "expired"
        : s === "answered"
          ? ANSWERED.has(x.display)
          : x.display === s);
  const counts = useMemo(() => Object.fromEntries((["open", "pending_approval", "sent", "answered", "expired", "withdrawn"] as const).map((s) => [s, quotes.filter((x) => inShow(x, s)).length])) as Record<Exclude<Show, "all">, number>, [quotes]);
  const shown = quotes.filter((x) => inShow(x, show) && (!mine || x.owner_id === me) && quoteMatches(x, q));
  const anyPrice = quotes.some((x) => x.summary?.pricing_view);

  return (
    <>
      <PageHeader
        title="Quotes"
        description="Quotes for your opportunities: build, get approval where needed, and send the client a PDF and link."
        actions={
          canAdd ? (
            <Button asChild className="h-11">
              <Link href="/crm/quotes/new">
                <Plus className="size-4" aria-hidden /> New quote
              </Link>
            </Button>
          ) : null
        }
      />
      <div className="mb-4 grid gap-3">
        <div className="relative max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="QUO-1001, title, client or opportunity" aria-label="Search quotes" className="h-11 pl-9 text-base md:text-sm" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <FilterChips<Show>
            label="Quote status"
            value={show}
            onChange={(v) => setShow(v ?? "open")}
            options={[
              { value: "open", label: "Open", count: counts.open },
              { value: "pending_approval", label: "Waiting for approval", count: counts.pending_approval },
              { value: "sent", label: "Sent", count: counts.sent },
              { value: "answered", label: "Client answered", count: counts.answered },
              { value: "expired", label: "Expired", count: counts.expired },
              { value: "withdrawn", label: "Withdrawn", count: counts.withdrawn },
              { value: "all", label: "All", count: quotes.length },
            ]}
          />
          <FilterChips<"mine"> label="Whose" value={mine ? "mine" : null} onChange={(v) => setMine(v === "mine")} clearable options={[{ value: "mine", label: "Mine" }]} />
        </div>
      </div>

      {shown.length === 0 ? (
        <EmptyState
          icon={FileText}
          title={quotes.length === 0 ? "No quotes yet" : "No quotes match"}
          description={quotes.length === 0 ? "Start one from an opportunity or a client. A quote is always for an opportunity, so the pipeline stays complete." : "Try another search or filter."}
          action={canAdd && quotes.length === 0 ? { label: "New quote", href: "/crm/quotes/new", icon: Plus } : undefined}
        />
      ) : (
        <>
          {/* Computers: a table. */}
          <div className="hidden overflow-hidden rounded-xl border bg-card md:block" data-quotes-table>
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">Quote</th>
                  <th className="px-3 py-2 font-medium">Client</th>
                  <th className="px-3 py-2 font-medium">Opportunity</th>
                  <th className="px-3 py-2 font-medium">Rev</th>
                  <th className="px-3 py-2 font-medium">Valid until</th>
                  {anyPrice && <th className="px-3 py-2 text-right font-medium">Excl. VAT</th>}
                  <th className="px-3 py-2 font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((x) => (
                  <tr key={x.id} className="border-t hover:bg-accent/40">
                    <td className="px-3 py-2">
                      <Link href={`/crm/quotes/${x.id}`} className="font-medium text-primary hover:underline">
                        {quoteRef(x.number)}
                        {x.variationNo ? <span className="ml-1 rounded bg-primary/10 px-1.5 py-0.5 text-xs font-medium text-primary" data-vo>VO-{x.variationNo}</span> : null}
                      </Link>
                      <div className="max-w-xs truncate">{x.title}</div>
                    </td>
                    <td className="px-3 py-2">{x.customerName ?? "—"}</td>
                    <td className="px-3 py-2">
                      <Link href={`/crm/opportunities/${x.opportunity_id}`} className="hover:underline">
                        {x.oppNumber ? oppRef(x.oppNumber) : "—"}
                      </Link>
                    </td>
                    <td className="px-3 py-2">{x.rev ?? "—"}</td>
                    <td className="px-3 py-2">{x.valid_until ? new Date(`${x.valid_until}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "—"}</td>
                    {anyPrice && <td className="px-3 py-2 text-right tabular-nums">{x.summary?.pricing_view ? money(x.summary.sell_excl) : ""}</td>}
                    <td className="px-3 py-2">
                      <StatusPill status={x.display} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {/* Phones: cards. */}
          <ul className="grid gap-2 md:hidden" data-quotes-cards>
            {shown.map((x) => (
              <li key={x.id}>
                <Link href={`/crm/quotes/${x.id}`} className="block rounded-xl border bg-card p-3 active:bg-accent/50">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-primary">
                        {quoteRef(x.number)}
                        {x.variationNo ? <span className="ml-1 rounded bg-primary/10 px-1.5 py-0.5 text-xs font-medium text-primary" data-vo>VO-{x.variationNo}</span> : null}
                        {x.rev ? ` · rev ${x.rev}` : ""}
                      </div>
                      <div className="break-words font-medium">{x.title}</div>
                      <div className="text-sm text-muted-foreground">{[x.customerName, x.oppNumber ? oppRef(x.oppNumber) : null].filter(Boolean).join(" · ")}</div>
                    </div>
                    <StatusPill status={x.display} />
                  </div>
                  {x.summary?.pricing_view && <div className="mt-2 text-sm tabular-nums">{money(x.summary.sell_excl)} excl. VAT</div>}
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

const PILL: Record<DisplayStatus, string> = {
  draft: "bg-primary/10 text-primary",
  pending_approval: "bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200",
  approved: "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200",
  sent: "bg-emerald-600 text-white",
  expired: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200",
  withdrawn: "bg-muted text-muted-foreground",
  accepted: "bg-emerald-800 text-white",
  declined: "bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-200",
  changes_requested: "bg-violet-100 text-violet-900 dark:bg-violet-950 dark:text-violet-200",
};
function StatusPill({ status }: { status: DisplayStatus }) {
  return (
    <span className={cn("inline-flex shrink-0 rounded-full px-2 py-0.5 text-xs font-medium", PILL[status])} data-status={status}>
      {DISPLAY_STATUS_LABEL[status]}
    </span>
  );
}
