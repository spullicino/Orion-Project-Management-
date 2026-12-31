import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { FolderKanban } from "lucide-react";
import { ageText, attentionKind, groupAttention, severityOf, SEVERITY_LABEL, type AttentionItem, type Severity } from "@/lib/work";
import { EmptyQueue } from "./queue-parts";

export const SEVERITY_CLASS: Record<Severity, string> = {
  // Solid red only for Critical (rare); High is an outline so a long list doesn't turn red (Prompt 16B).
  critical: "bg-destructive text-white",
  high: "border border-destructive/50 text-destructive",
  medium: "bg-warning/25 text-foreground",
  low: "bg-muted text-muted-foreground",
};

/** One exception: severity, what, where, how long (the age, always shown), and one action. */
export function AttentionRowView({ i, nowMs, inGroup = false }: { i: AttentionItem; nowMs: number; inGroup?: boolean }) {
  const sev = severityOf(i);
  const k = attentionKind(i.kind);
  const age = ageText(i.since, nowMs);
  return (
    <li className="grid gap-2 p-4 md:grid-cols-[6rem_minmax(0,1fr)_9rem_7.5rem] md:items-center md:gap-3 md:px-4 md:py-2" data-attention-row={i.kind} data-severity={sev} data-key={i.key}>
      <div className="flex items-center justify-between gap-2 md:block">
        <span className={cn("inline-flex rounded-full px-2 py-0.5 text-xs font-semibold", SEVERITY_CLASS[sev])}>{SEVERITY_LABEL[sev]}</span>
        <span className="text-sm font-semibold tabular-nums md:hidden" data-age={age}>
          {k.verb} {age}
        </span>
      </div>
      <div className="min-w-0">
        <Link href={i.href} className="-my-2.5 line-clamp-2 break-words py-2.5 font-medium hover:underline md:my-0 md:line-clamp-1 md:py-0">
          {i.title}
        </Link>
        <span className="mt-0.5 line-clamp-1 block text-sm text-muted-foreground">
          <Badge variant="outline" className="mr-1.5 align-middle">
            {k.one}
          </Badge>
          {inGroup && i.group ? i.context?.replace(i.group.label, "").replace(/^ · /, "") : i.context}
        </span>
      </div>
      <span className="hidden text-sm font-semibold tabular-nums md:block" title={i.since ?? undefined}>
        {k.verb} {age}
      </span>
      {/* One quiet button per row — a column of solid blue buttons drowned out what matters. */}
      <Button asChild size="sm" variant="outline" className="w-full md:w-auto md:justify-self-end">
        <Link href={i.href}>{i.action}</Link>
      </Button>
    </li>
  );
}

export function AttentionList({ items, nowMs }: { items: AttentionItem[]; nowMs: number }) {
  if (!items.length) return <EmptyQueue>Nothing needs attention right now. 👍</EmptyQueue>;
  return (
    <div className="overflow-hidden rounded-xl border bg-card">
      <div className="hidden border-b bg-muted/40 px-4 py-2 text-xs font-medium text-muted-foreground md:grid md:grid-cols-[6rem_minmax(0,1fr)_9rem_7.5rem] md:gap-3" aria-hidden>
        <span>Severity</span>
        <span>What</span>
        <span>Age</span>
        <span />
      </div>
      <ul className="divide-y" data-attention-list>
        {groupAttention(items).map((b) =>
          b.type === "row" ? (
            <AttentionRowView key={b.item.key} i={b.item} nowMs={nowMs} />
          ) : (
            <li key={b.key} data-attention-group={b.key} data-count={b.items.length}>
              <div className="flex min-h-11 items-center gap-2 bg-muted/30 px-4 py-2 text-sm">
                <FolderKanban className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                <Link href={b.href} className="-my-2 min-w-0 truncate py-2 font-semibold hover:underline">
                  {b.label}
                </Link>
                <span className="shrink-0 text-muted-foreground">· {b.items.length} overdue tasks</span>
              </div>
              <ul className="divide-y border-t md:pl-6" aria-label={`${b.label}: ${b.items.length} overdue tasks`}>
                {b.items.map((i) => (
                  <AttentionRowView key={i.key} i={i} nowMs={nowMs} inGroup />
                ))}
              </ul>
            </li>
          ),
        )}
      </ul>
    </div>
  );
}
