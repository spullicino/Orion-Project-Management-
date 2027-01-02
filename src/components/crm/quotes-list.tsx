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
import { QUOTE_STATUS_LABEL, money, quoteMatches, quoteRef } from "@/lib/quotes";
import { cn } from "@/lib/utils";

type Show = "draft" | "withdrawn" | "all";

export function QuotesList({ quotes, me, canAdd }: { quotes: QuoteListItem[]; me: string; canAdd: boolean }) {
  const [show, setShow] = useState<Show>("draft");
  const [mine, setMine] = useState(false);
  const [q, setQ] = useState("");
  const counts = useMemo(() => ({ draft: quotes.filter((x) => x.status === "draft").length, withdrawn: quotes.filter((x) => x.status === "withdrawn").length }), [quotes]);
  const shown = quotes.filter((x) => (show === "all" || x.status === show) && (!mine || x.owner_id === me) && quoteMatches(x, q));
  const anyPrice = quotes.some((x) => x.summary?.pricing_view);

  return (
    <>
      <PageHeader
        title="Quotes"
        description="Draft quotes for your opportunities. Sending, approval and the customer's answer come later."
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
            onChange={(v) => setShow(v ?? "draft")}
            options={[
              { value: "draft", label: "Draft", count: counts.draft },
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
                      <StatusPill status={x.status} />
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
                        {x.rev ? ` · rev ${x.rev}` : ""}
                      </div>
                      <div className="break-words font-medium">{x.title}</div>
                      <div className="text-sm text-muted-foreground">{[x.customerName, x.oppNumber ? oppRef(x.oppNumber) : null].filter(Boolean).join(" · ")}</div>
                    </div>
                    <StatusPill status={x.status} />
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

function StatusPill({ status }: { status: QuoteListItem["status"] }) {
  return (
    <span className={cn("inline-flex shrink-0 rounded-full px-2 py-0.5 text-xs font-medium", status === "draft" ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground")}>
      {QUOTE_STATUS_LABEL[status]}
    </span>
  );
}
