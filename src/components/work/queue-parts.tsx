import { AlertTriangle } from "lucide-react";
import Link from "next/link";
import { ScrollRow } from "@/components/lists/list-controls";
import { cn } from "@/lib/utils";

/** A row of filter chips (links): the count on each is the list it opens. */
export function FilterChips({ label, items, current }: { label: string; items: { key: string; label: string; href: string; count?: number }[]; current: string | null }) {
  return (
    // Phones: one row that scrolls sideways (compact, with a fade while there's more); computers: wrap.
    <nav aria-label={label} className="mb-4">
      <ScrollRow label={label} current={current}>
      {items.map((i) => {
        const on = i.key === (current ?? "");
        return (
          <Link
            key={i.key || "all"}
            href={i.href}
            aria-current={on ? "page" : undefined}
            data-chip={i.key || "all"}
            data-count={i.count}
            className={cn(
              "inline-flex h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-sm font-medium md:h-9 md:px-4",
              on ? "border-primary bg-primary text-primary-foreground" : "bg-card text-muted-foreground hover:bg-accent hover:text-foreground",
            )}
          >
            {i.label}
            {i.count !== undefined && <span className={cn("rounded-full px-1.5 text-xs tabular-nums", on ? "bg-primary-foreground/20" : "bg-muted")}>{i.count}</span>}
          </Link>
        );
      })}
      </ScrollRow>
    </nav>
  );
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
