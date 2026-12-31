import { AlertTriangle } from "lucide-react";
import { FacetChips } from "./facet-chips";
import { cn } from "@/lib/utils";

/** A row of filter chips (links): the count on each is the list it opens. */
export function FilterChips({ label, items, current }: { label: string; items: { key: string; label: string; href: string; count?: number }[]; current: string | null }) {
  // Phones: one row that scrolls sideways (compact, with a fade while there's more); computers: wrap.
  return <FacetChips label={label} items={items} current={current} />;
}

/** Some sources couldn't be read this time: say which, so a short list is never mistaken for "all done". */
export function PartialNotice({ failed }: { failed: string[] }) {
  if (!failed.length) return null;
  return (
    <p role="status" data-failed={failed.join(",")} className="mb-4 flex items-start gap-2 rounded-xl border border-warning/50 bg-warning/10 p-3 text-sm">
      <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span>
        Couldn&apos;t load {failed.join(", ")} just now — this list may be missing some of those. Pull to refresh or try again in a minute.
      </span>
    </p>
  );
}

/** A group heading with its count (the number matches the rows below it). */
export function GroupHeading({ id, label, count, tone }: { id: string; label: string; count: number; tone?: "bad" }) {
  return (
    <h2 id={id} className="mb-2 flex scroll-mt-20 items-center gap-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground" data-group={id} data-count={count}>
      <span className={tone === "bad" ? "text-destructive" : undefined}>{label}</span>
      <span className={cn("rounded-full px-2 text-xs tabular-nums", tone === "bad" ? "bg-destructive/15 text-destructive" : "bg-muted")}>{count}</span>
    </h2>
  );
}

export function EmptyQueue({ children }: { children: React.ReactNode }) {
  return <p className="rounded-xl border border-dashed p-10 text-center text-muted-foreground" data-empty>{children}</p>;
}
