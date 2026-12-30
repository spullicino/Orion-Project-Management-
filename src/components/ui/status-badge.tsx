import type { LucideIcon } from "lucide-react";
import type { StatusStyle } from "@/lib/status";
import { cn } from "@/lib/utils";

/**
 * A status pill using the labels and colours in lib/status.ts, e.g.
 *   <StatusBadge status={TICKET_STATUS[t.status]} />
 *   <StatusBadge status={PROJECT_STATUS.on_hold} size="sm" />
 * Statuses stored with a hex colour (general tasks, per-project task statuses)
 * pass `color` instead: a coloured dot + the word, so colour is never the only cue.
 */
export type StatusBadgeProps = {
  status?: StatusStyle;
  /** Overrides status.label. */
  label?: string;
  /** Tailwind background + text classes (overrides status.tone). */
  tone?: string;
  /** A hex colour, shown as a dot on a neutral pill (for statuses kept as hex). */
  color?: string;
  icon?: LucideIcon;
  size?: "sm" | "default";
  /** Extra words for screen readers, e.g. "Ticket status". */
  srPrefix?: string;
  title?: string;
  className?: string;
};

const SIZE = {
  sm: "h-6 gap-1 px-2 text-xs [&_svg]:size-3.5",
  default: "h-7 gap-1.5 px-2.5 text-sm [&_svg]:size-4",
} as const;

export function StatusBadge({ status, label, tone, color, icon: Icon, size = "sm", srPrefix, title, className }: StatusBadgeProps) {
  const text = label ?? status?.label ?? "";
  const classes = color ? "border bg-card text-foreground" : (tone ?? status?.tone ?? "bg-muted text-muted-foreground");
  return (
    <span className={cn("inline-flex shrink-0 items-center whitespace-nowrap rounded-full font-semibold", SIZE[size], classes, className)} title={title}>
      {color && <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: color }} aria-hidden />}
      {Icon && <Icon aria-hidden />}
      {srPrefix && <span className="sr-only">{srPrefix}: </span>}
      {text}
    </span>
  );
}
