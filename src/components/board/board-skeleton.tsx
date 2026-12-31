import { Loader2 } from "lucide-react";
import { LoadingArea, Skeleton as Base } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/** A bit darker than the default, so the shape of the page is clear on the light background. */
function Skeleton({ className, style }: { className?: string; style?: React.CSSProperties }) {
  return <Base className={cn("bg-foreground/10", className)} style={style} />;
}

/** "Loading the board…" in words too (not only grey shapes). */
function LoadingLine({ text }: { text: string }) {
  return (
    <p className="mb-3 flex items-center gap-2 text-sm text-muted-foreground" aria-hidden>
      <Loader2 className="size-4 animate-spin" /> {text}
    </p>
  );
}

/** Project name and the tab row (while a project opens). */
export function ProjectHeaderSkeleton() {
  return (
    <div className="mb-5" data-skeleton="project-header">
      <Skeleton className="mb-4 h-8 w-64 max-w-full" />
      <div className="flex gap-3 overflow-hidden border-b pb-3">
        {[72, 52, 60, 52, 70, 96].map((w, i) => (
          <Skeleton key={i} className="h-5 shrink-0" style={{ width: w }} />
        ))}
      </div>
    </div>
  );
}

function FilterBarSkeleton() {
  return (
    <div className="mb-4 flex flex-wrap gap-2">
      <Skeleton className="h-11 w-full sm:w-64" />
      <Skeleton className="hidden h-11 w-48 sm:block" />
      <Skeleton className="hidden h-11 w-44 sm:block" />
    </div>
  );
}

/** Board: filters, then groups of task rows (name + a few columns), like the real table. */
export function BoardSkeleton({ withHeader = false }: { withHeader?: boolean }) {
  return (
    <LoadingArea label="Loading the board" kind="board">
      <div data-skeleton="board">
        {withHeader && <ProjectHeaderSkeleton />}
        <LoadingLine text="Loading the board…" />
        <FilterBarSkeleton />
        {[4, 3].map((rows, g) => (
          <div key={g} className="mb-6">
            <div className="mb-2 flex items-center gap-2">
              <Skeleton className="size-3 rounded-full" />
              <Skeleton className="h-5 w-32" />
            </div>
            <div className="overflow-hidden rounded-xl border bg-card">
              <div className="flex gap-4 border-b px-3 py-2.5">
                <Skeleton className="h-4 flex-1" />
                {[100, 80, 80, 80].map((w, i) => (
                  <Skeleton key={i} className="hidden h-4 shrink-0 md:block" style={{ width: w }} />
                ))}
              </div>
              {Array.from({ length: rows }, (_, r) => (
                <div key={r} className="flex items-center gap-4 border-b px-3 py-3 last:border-b-0">
                  <Skeleton className="h-5 flex-1" />
                  <Skeleton className="h-7 w-24 shrink-0 rounded-full" />
                  {[80, 80, 80].map((w, i) => (
                    <Skeleton key={i} className="hidden h-5 shrink-0 md:block" style={{ width: w }} />
                  ))}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </LoadingArea>
  );
}

/** Kanban: filters, then status columns with a few cards each. */
export function KanbanSkeleton({ withHeader = false }: { withHeader?: boolean }) {
  return (
    <LoadingArea label="Loading Kanban" kind="kanban">
      <div data-skeleton="kanban">
        {withHeader && <ProjectHeaderSkeleton />}
        <LoadingLine text="Loading Kanban…" />
        <FilterBarSkeleton />
        <div className="flex gap-4 overflow-hidden">
          {[3, 2, 1, 2].map((cards, c) => (
            <div key={c} className="w-[85vw] shrink-0 rounded-xl bg-foreground/5 p-2 sm:w-72 md:flex-1">
              <Skeleton className="mb-3 h-9" />
              <div className="grid gap-2">
                {Array.from({ length: cards }, (_, i) => (
                  <div key={i} className="grid gap-2 rounded-lg border bg-card p-3">
                    <Skeleton className="h-3 w-24" />
                    <Skeleton className="h-5" />
                    <Skeleton className="h-4 w-2/3" />
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </LoadingArea>
  );
}
