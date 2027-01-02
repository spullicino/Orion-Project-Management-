import { BellRing, Building2, ChartNoAxesColumn, ChevronRight, FileText, Gavel, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { Card } from "@/components/ui/card";
import type { HubTile } from "@/lib/data/crm-hub";
import { maltaWhen } from "@/lib/crm";
import { cn } from "@/lib/utils";

const ICON: Record<HubTile["key"], LucideIcon> = { tenders: Gavel, follow_ups: BellRing, opportunities: ChartNoAxesColumn, quotes: FileText, no_owner: Building2 };

/**
 * CRM next actions (24E), on Today and My Work: one card per thing waiting for you — a count that opens
 * the list already filtered, and the most urgent one with its date. Nothing to do: nothing shown.
 */
export function CrmHub({ tiles, nowMs, className }: { tiles: HubTile[]; nowMs: number; className?: string }) {
  if (!tiles.length) return null;
  return (
    <section aria-labelledby="crm-hub" className={cn("mb-6", className)} data-crm-hub>
      <h2 id="crm-hub" className="mb-2 text-base font-semibold">
        CRM — next actions
      </h2>
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {tiles.map((t) => {
          const Icon = ICON[t.key];
          const late = t.top?.due && Date.parse(t.top.due) < nowMs;
          return (
            <li key={t.key} data-crm-hub-tile={t.key} data-count={t.count}>
              <Card className="grid h-full gap-0 overflow-hidden p-0">
                <Link href={t.href} className="flex min-h-12 items-center gap-2 px-4 py-2 font-medium hover:bg-accent/50">
                  <Icon className="size-5 shrink-0 text-primary" aria-hidden />
                  <span className="min-w-0 flex-1">{t.label}</span>
                  <span className="rounded-full bg-primary/10 px-2 text-sm font-semibold text-primary">{t.count}</span>
                  <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
                </Link>
                {t.top && (
                  <Link href={t.top.href} className="grid min-h-12 gap-0.5 border-t px-4 py-2 text-sm hover:bg-accent/50">
                    <span className="break-words font-medium">{t.top.title}</span>
                    {(t.top.detail || t.top.due) && (
                      <span className="text-muted-foreground">
                        {t.top.detail}
                        {t.top.detail && t.top.due ? " · " : ""}
                        {t.top.due && <span className={cn(late && "font-medium text-destructive")}>{late ? "was due " : "due "}{maltaWhen(t.top.due)}</span>}
                      </span>
                    )}
                  </Link>
                )}
              </Card>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
