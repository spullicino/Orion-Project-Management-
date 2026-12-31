import { ArrowRight, Wrench } from "lucide-react";
import { MAINT_DUE_KIND, TONE } from "@/lib/status";
import Link from "next/link";
import { Card, CardContent } from "@/components/ui/card";
import { addDays, dueLabel, MAINT_KIND } from "@/lib/maintenance";
import { cn } from "@/lib/utils";
import type { MaintListItem } from "@/types/aftersales";

/** What needs doing soon: from the full list of plans, the ones for this person (and, for managers, everything overdue or nobody has). */
export function pickMaintHome(plans: MaintListItem[], meId: string, today: string, manager: boolean) {
  const soon = (p: MaintListItem) => p.status === "active" && !!p.due && p.due <= addDays(today, p.remind_days);
  const mine = plans.filter((p) => soon(p) && p.assigned_to === meId);
  const overdue = plans.filter((p) => p.status === "active" && !!p.due && p.due < today);
  const unassigned = plans.filter((p) => soon(p) && !p.assigned_to);
  const rows = manager ? [...mine, ...overdue.filter((p) => p.assigned_to !== meId), ...unassigned.filter((p) => !!p.due && p.due >= today)] : mine;
  // "Date to confirm": the person in charge sees theirs; managers see them all.
  const undated = plans.filter((p) => p.status === "active" && !p.next_due && (manager || p.assigned_to === meId)).length;
  return { rows, mine: mine.length, overdue: overdue.length, unassigned: unassigned.length, undated };
}

export function MaintHome({ plans, meId, today, manager, limit = 3 }: { plans: MaintListItem[]; meId: string; today: string; manager: boolean; limit?: number }) {
  const { rows, mine, overdue, unassigned, undated } = pickMaintHome(plans, meId, today, manager);
  if (!rows.length && !undated) return null;
  const parts = [
    mine ? `${mine} for you` : null,
    manager && overdue ? `${overdue} ${overdue === 1 ? "plan" : "plans"} overdue` : null,
    manager && unassigned ? `${unassigned} nobody has` : null,
  ].filter(Boolean);
  const undatedText = `${undated} plan${undated === 1 ? "" : "s"} need${undated === 1 ? "s" : ""} a date`;
  return (
    <Card>
      <CardContent className="grid gap-3 p-4 md:p-5">
        <Link href="/aftersales/maintenance" className="flex items-center gap-3 rounded-lg">
          <Wrench className="size-6 shrink-0 text-primary" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="block text-lg font-semibold leading-tight">Maintenance due</span>
            {parts.length > 0 && <span className={cn("block text-sm", manager && overdue ? "font-semibold text-destructive" : "text-muted-foreground")}>{parts.join(" · ")}</span>}
            {undated > 0 && <span className="block text-sm font-medium text-amber-800 dark:text-amber-300">📅 {undatedText} — chase the client</span>}
          </span>
          <ArrowRight className="size-5 shrink-0 text-muted-foreground" aria-hidden />
        </Link>
        {rows.length > 0 && (
          <ul className="grid divide-y overflow-hidden rounded-xl border">
          {rows.slice(0, limit).map((p) => (
            <li key={p.id}>
              <Link href={`/aftersales/maintenance/${p.id}`} className="grid gap-1 p-3 hover:bg-accent/50">
                <span className="flex min-w-0 items-baseline gap-2">
                  <span aria-hidden>{MAINT_KIND[p.kind].emoji}</span>
                  <span className="min-w-0 truncate font-medium">{p.title}</span>
                </span>
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                  <span className={cn("inline-flex h-6 items-center rounded-full px-2 text-xs font-semibold", TONE[MAINT_DUE_KIND[p.due && p.due < today ? "overdue" : "month"]])}>{dueLabel(p.due, today)}</span>
                  <span className="min-w-0 truncate text-muted-foreground">
                    {p.customer.name}
                    {p.assigned_to !== meId && ` · ${p.assigned_name ?? "nobody has it"}`}
                  </span>
                </span>
              </Link>
            </li>
          ))}
          </ul>
        )}
        {rows.length > limit && (
          <Link href="/aftersales/maintenance" className="justify-self-start text-sm font-medium text-primary hover:underline">
            See all {rows.length}
          </Link>
        )}
      </CardContent>
    </Card>
  );
}
