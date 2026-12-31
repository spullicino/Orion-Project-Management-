import { AlarmClock, CalendarClock, Pause, ShieldCheck, ShieldOff } from "lucide-react";
import { TICKET_PRIORITY, TICKET_STATUS, warrantyState, type SlaInfo } from "@/lib/aftersales";
import { StatusBadge } from "@/components/ui/status-badge";
import { SLA_KIND, TONE } from "@/lib/status";
import { cn, formatDate } from "@/lib/utils";
import type { TicketPriority, TicketStatus } from "@/types/database";

const pill = "inline-flex h-6 shrink-0 items-center gap-1 rounded-full px-2 text-xs font-semibold";

export function StatusPill({ status, className }: { status: TicketStatus; className?: string }) {
  return <StatusBadge status={TICKET_STATUS[status]} srPrefix="Status" className={className} />;
}

export function PriorityPill({ priority, className, hideNormal }: { priority: TicketPriority; className?: string; hideNormal?: boolean }) {
  if (hideNormal && priority === "normal") return null;
  return <StatusBadge status={TICKET_PRIORITY[priority]} srPrefix="Priority" className={className} />;
}

export function WarrantyBadge({ end, today, className }: { end: string | null; today: string; className?: string }) {
  const w = warrantyState(end, today);
  if (!w) return null;
  return w === "in" ? (
    <span className={cn(pill, TONE.success, className)}>
      <ShieldCheck className="size-3.5" aria-hidden /> Under warranty until {formatDate(end)}
    </span>
  ) : (
    <span className={cn(pill, TONE.neutral, className)}>
      <ShieldOff className="size-3.5" aria-hidden /> Warranty ended {formatDate(end)}
    </span>
  );
}

/** "Reply due in 3 h" (amber when under 2 h), "Reply overdue by 2 h" (red), or the clock stopped while waiting. */
export function SlaPill({ info, className, showPaused }: { info: SlaInfo | null; className?: string; showPaused?: boolean }) {
  if (!info || (info.paused && !info.visit && !showPaused)) return null;
  if (info.visit)
    return (
      <span className={cn(pill, TONE[SLA_KIND.visit], className)} title="Visit booked — the clock is stopped until then">
        <CalendarClock className="size-3.5" aria-hidden /> {info.label}
      </span>
    );
  const tone = TONE[SLA_KIND[info.paused ? "paused" : info.overdue ? "overdue" : info.soon ? "soon" : "running"]];
  return (
    <span className={cn(pill, tone, className)}>
      {info.paused ? <Pause className="size-3.5" aria-hidden /> : <AlarmClock className="size-3.5" aria-hidden />} {info.label}
    </span>
  );
}
