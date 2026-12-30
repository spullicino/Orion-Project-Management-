import { AlertOctagon, AlertTriangle, CheckCircle2 } from "lucide-react";
import { type HealthLevel, type RiskLevel } from "@/lib/health";
import { StatusBadge } from "@/components/ui/status-badge";
import { HEALTH_LABEL, HEALTH_TONE, RISK_LABEL } from "@/lib/status";
import { cn } from "@/lib/utils";

const STYLE: Record<HealthLevel, { cls: string; Icon: typeof CheckCircle2 }> = {
  green: { cls: HEALTH_TONE.green, Icon: CheckCircle2 },
  amber: { cls: HEALTH_TONE.amber, Icon: AlertTriangle },
  red: { cls: HEALTH_TONE.red, Icon: AlertOctagon },
};

/** Project health: always icon + words + colour (never colour alone). */
export function HealthBadge({ level, title, className }: { level: HealthLevel; title?: string; className?: string }) {
  const { cls, Icon } = STYLE[level];
  return <StatusBadge label={HEALTH_LABEL[level]} tone={cls} icon={Icon} srPrefix="Project health" title={title} className={className} />;
}

/** Small warning next to a task that is late or at risk. */
export function RiskIcon({ level, reason, withText }: { level: RiskLevel; reason: string; withText?: boolean }) {
  const Icon = level === "red" ? AlertOctagon : AlertTriangle;
  return (
    <span
      className={cn("inline-flex shrink-0 items-center gap-1 text-xs font-medium", level === "red" ? "text-destructive" : "text-amber-700 dark:text-amber-400")}
      title={reason}
      role="img"
      aria-label={`${RISK_LABEL[level]}: ${reason}`}
    >
      <Icon className="size-4" aria-hidden />
      {withText && <span className="truncate">{reason}</span>}
    </span>
  );
}
