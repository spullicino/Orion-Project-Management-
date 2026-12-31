import Link from "next/link";
import { ProjectTag } from "@/components/today/today-parts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { dueText, groupWork, WORK_TYPE_LABEL, type WorkItem } from "@/lib/work";
import { EmptyQueue, GroupHeading } from "./queue-parts";

/**
 * My Work rows in Overdue / Today / Next 7 days / No date (/ Later). Phones: cards with a big action
 * button; computers: dense rows in columns (type · what · due · status · owner · action).
 */
export function WorkList({ items, today, nowMs, showOwner }: { items: WorkItem[]; today: string; nowMs: number; showOwner: boolean }) {
  const groups = groupWork(items, today);
  if (!groups.length) return <EmptyQueue>Nothing open here. 🎉</EmptyQueue>;
  return (
    <div className="grid gap-6">
      {groups.map((g) => (
        <section key={g.key} aria-labelledby={`work-${g.key}`} data-work-group={g.key}>
          <GroupHeading id={`work-${g.key}`} label={g.label} count={g.items.length} tone={g.key === "overdue" ? "bad" : undefined} />
          <div className="overflow-hidden rounded-xl border bg-card">
            <div className={cn("hidden border-b bg-muted/40 px-4 py-2 text-xs font-medium text-muted-foreground md:grid md:gap-3", cols(showOwner))} aria-hidden>
              <span>Type</span>
              <span>What</span>
              <span>Due</span>
              <span>Status</span>
              {showOwner && <span>Owner</span>}
              <span />
            </div>
            <ul className="divide-y">
              {g.items.map((i) => (
                <WorkRow key={i.key} i={i} today={today} nowMs={nowMs} showOwner={showOwner} />
              ))}
            </ul>
          </div>
        </section>
      ))}
    </div>
  );
}

const cols = (owner: boolean) => (owner ? "md:grid-cols-[7.5rem_minmax(0,1fr)_8.5rem_9rem_8rem_7.5rem]" : "md:grid-cols-[7.5rem_minmax(0,1fr)_8.5rem_9rem_7.5rem]");

function WorkRow({ i, today, nowMs, showOwner }: { i: WorkItem; today: string; nowMs: number; showOwner: boolean }) {
  const due = dueText(i, today, nowMs);
  return (
    <li className={cn("grid gap-2 p-4 md:items-center md:gap-3 md:px-4 md:py-2", cols(showOwner))} data-work-row={i.type} data-key={i.key}>
      <div className="flex items-center justify-between gap-2 md:block">
        <Badge variant="outline" className="shrink-0">
          {WORK_TYPE_LABEL[i.type]}
        </Badge>
        <span className="text-xs text-muted-foreground md:hidden">{i.status}</span>
      </div>
      <div className="min-w-0">
        <Link href={i.action.href} className="-my-2.5 line-clamp-2 break-words py-2.5 font-medium hover:underline md:my-0 md:line-clamp-1 md:py-0">
          {i.title}
        </Link>
        {i.visitAt && (
          <span className="mt-0.5 block text-sm font-medium text-primary" data-visit-at={i.visitAt}>
            Visit booked: {dueText({ due: i.visitAt, timed: true }, today, nowMs)}
          </span>
        )}
        {i.context && (
          <span className="mt-0.5 block text-sm text-muted-foreground">
            {i.color ? <ProjectTag name={i.context} color={i.color} className="max-w-full" /> : <span className="line-clamp-1 break-words">{i.context}</span>}
          </span>
        )}
      </div>
      <span className={cn("text-sm", i.overdue ? "font-medium text-destructive" : "text-muted-foreground")} data-due={i.due ?? ""}>
        <span className="md:hidden">Due: </span>
        {due}
        {showOwner && i.ownerName && <span className="md:hidden"> · {i.ownerName}</span>}
      </span>
      <span className="hidden truncate text-sm md:block">{i.status}</span>
      {showOwner && <span className="hidden truncate text-sm text-muted-foreground md:block">{i.ownerName ?? "—"}</span>}
      <Button asChild size="sm" variant={i.overdue ? "default" : "outline"} className="w-full md:w-auto md:justify-self-end">
        <Link href={i.action.href}>{i.action.label}</Link>
      </Button>
    </li>
  );
}
