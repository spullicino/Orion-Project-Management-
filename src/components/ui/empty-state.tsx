import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** A button or link inside an empty state: give `href` for a link, or `onClick`. */
export type EmptyStateAction = { label: string; href?: string; onClick?: () => void; icon?: LucideIcon };

/**
 * "Nothing here yet" — and what to do next. Same look as today's dashed boxes,
 * with an optional icon, a short description and up to two actions
 * (primary = blue, secondary = outline).
 */
export function EmptyState({
  title,
  description,
  icon: Icon,
  action,
  secondaryAction,
  size = "default",
  kind = "empty",
  className,
}: {
  /** "empty": there's nothing yet; "filtered": there is, but not with these filters (Prompt 15). */
  kind?: "empty" | "filtered";
  title: string;
  description?: React.ReactNode;
  icon?: LucideIcon;
  action?: EmptyStateAction;
  secondaryAction?: EmptyStateAction;
  /** "sm" for inside a card or a short list. */
  size?: "sm" | "default";
  className?: string;
}) {
  return (
    <div
      data-empty={kind}
      className={cn(
        "flex flex-col items-center gap-2 rounded-xl border border-dashed text-center",
        size === "sm" ? "p-4" : "px-6 py-8",
        className,
      )}
    >
      {Icon && (
        <span className={cn("flex items-center justify-center rounded-full bg-muted text-muted-foreground", size === "sm" ? "size-10" : "size-12")}>
          <Icon className={size === "sm" ? "size-5" : "size-6"} aria-hidden />
        </span>
      )}
      <p className={cn("font-medium text-foreground", size === "sm" && "text-sm")}>{title}</p>
      {description && <div className={cn("max-w-prose text-muted-foreground", size === "sm" ? "text-xs" : "text-sm")}>{description}</div>}
      {(action || secondaryAction) && (
        <div className="mt-2 flex w-full flex-col items-stretch justify-center gap-2 sm:w-auto sm:flex-row sm:items-center">
          {action && <EmptyAction action={action} variant="default" />}
          {secondaryAction && <EmptyAction action={secondaryAction} variant="outline" />}
        </div>
      )}
    </div>
  );
}

function EmptyAction({ action, variant }: { action: EmptyStateAction; variant: "default" | "outline" }) {
  const { label, href, onClick, icon: Icon } = action;
  const inner = (
    <>
      {Icon && <Icon aria-hidden />}
      {label}
    </>
  );
  return href ? (
    <Button asChild variant={variant}>
      <Link href={href}>{inner}</Link>
    </Button>
  ) : (
    <Button type="button" variant={variant} onClick={onClick}>
      {inner}
    </Button>
  );
}
