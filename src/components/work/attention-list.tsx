import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ageText, attentionKind, severityOf, SEVERITY_LABEL, type AttentionItem, type Severity } from "@/lib/work";
import { EmptyQueue } from "./queue-parts";

export const SEVERITY_CLASS: Record<Severity, string> = {
  critical: "bg-destructive text-white",
  high: "bg-destructive/15 text-destructive",
  medium: "bg-warning/25 text-foreground",
  low: "bg-muted text-muted-foreground",
};

/** One exception: severity, what, where, how long (the age, always shown), and one action. */
export function AttentionRowView({ i, nowMs }: { i: AttentionItem; nowMs: number }) {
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
          {i.context}
        </span>
      </div>
      <span className="hidden text-sm font-semibold tabular-nums md:block" title={i.since ?? undefined}>
        {k.verb} {age}
      </span>
      <Button asChild size="sm" variant={sev === "critical" ? "default" : "outline"} className="w-full md:w-auto md:justify-self-end">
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
        {items.map((i) => (
          <AttentionRowView key={i.key} i={i} nowMs={nowMs} />
        ))}
      </ul>
    </div>
  );
}
