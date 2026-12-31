import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

/** Grey placeholder shapes shown while a page loads. */
export function Skeleton({ className, style }: { className?: string; style?: React.CSSProperties }) {
  return <div className={cn("animate-pulse rounded-lg bg-muted motion-reduce:animate-none", className)} style={style} aria-hidden />;
}

/**
 * Loading, said in words (Prompt 15): a small "Loading tickets…" pill above the shapes, so a page that's
 * still loading never looks like a page with no records. Screen readers hear it once.
 */
export function LoadingArea({ children, label = "Loading", kind }: { children: React.ReactNode; label?: string; /** Which layout the shapes copy (tests, styling). */ kind?: string }) {
  return (
    <div role="status" aria-live="polite" aria-busy="true" data-skeleton={kind ?? "page"}>
      <p className="mb-3 inline-flex items-center gap-2 rounded-full bg-muted px-3 py-1 text-sm font-medium text-muted-foreground" data-loading-label>
        <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />
        {label}…
      </p>
      {children}
    </div>
  );
}
