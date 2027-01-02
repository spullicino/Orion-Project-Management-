import { FileText, Plus } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { QuoteListItem } from "@/lib/data/quotes";
import { QUOTE_STATUS_LABEL, money, quoteRef } from "@/lib/quotes";
import { cn } from "@/lib/utils";

/** The quotes of an opportunity or a client (database update 0080), with New quote for people who may add one. */
export function QuotesCard({ quotes, newHref, className }: { quotes: QuoteListItem[]; newHref: string | null; className?: string }) {
  return (
    <Card className={className} data-quotes-card>
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0">
        <CardTitle className="flex items-center gap-2 text-base">
          <FileText className="size-4" aria-hidden /> Quotes
        </CardTitle>
        {newHref && (
          <Button asChild variant="outline" className="h-11 md:h-9">
            <Link href={newHref}>
              <Plus className="size-4" aria-hidden /> New quote
            </Link>
          </Button>
        )}
      </CardHeader>
      <CardContent>
        {quotes.length === 0 ? (
          <p className="text-sm text-muted-foreground">No quotes yet.</p>
        ) : (
          <ul className="grid gap-1">
            {quotes.map((q) => (
              <li key={q.id}>
                <Link href={`/crm/quotes/${q.id}`} className="flex min-h-11 flex-wrap items-center gap-x-2 gap-y-0.5 rounded-lg px-2 py-1 hover:bg-accent">
                  <span className="font-medium text-primary">{quoteRef(q.number)}</span>
                  {q.rev && <span className="text-sm text-muted-foreground">rev {q.rev}</span>}
                  <span className="min-w-0 flex-1 truncate text-sm">{q.title}</span>
                  {q.summary?.pricing_view && <span className="text-sm tabular-nums">{money(q.summary.sell_excl)}</span>}
                  <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", q.status === "draft" ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground")}>{QUOTE_STATUS_LABEL[q.status]}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
