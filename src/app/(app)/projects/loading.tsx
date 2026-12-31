"use client";

import { usePathname } from "next/navigation";
import { useSyncExternalStore } from "react";
import { BoardSkeleton, KanbanSkeleton, ProjectHeaderSkeleton } from "@/components/board/board-skeleton";
import { LoadingArea, Skeleton } from "@/components/ui/skeleton";
import { readLayout, subscribeLayout } from "@/lib/project-layout";
import { projectLoadingKind } from "@/lib/project-loading";

/**
 * Opening a project (its header loads with it): the shape of the tab being
 * opened — Board rows, Kanban columns — rather than a mostly blank page.
 */
export default function Loading() {
  const kind = projectLoadingKind(usePathname());
  if (kind === "board") return <BoardSkeleton withHeader />;
  if (kind === "kanban") return <KanbanSkeleton withHeader />;
  if (kind === "project")
    return (
      <LoadingArea>
        <ProjectHeaderSkeleton />
        <div className="grid gap-2">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-12" />
          ))}
        </div>
      </LoadingArea>
    );
  return <ProjectsListSkeleton />;
}

/** The projects list: tabs, search, then cards or rows — whichever this device shows (Prompt 15B). */
function ProjectsListSkeleton() {
  const layout = useSyncExternalStore(subscribeLayout, readLayout, () => "cards" as const);
  return (
    <LoadingArea label="Loading projects" kind={layout === "list" ? "projects-list" : "projects-cards"}>
      <Skeleton className="mb-2 h-9 w-40" />
      <Skeleton className="mb-4 h-4 w-72 max-w-full" />
      <div className="mb-3 flex gap-2 overflow-hidden">
        {Array.from({ length: 5 }, (_, i) => (
          <Skeleton key={i} className="h-11 w-24 shrink-0 rounded-full md:h-9" />
        ))}
      </div>
      <div className="mb-4 flex gap-2">
        <Skeleton className="h-11 flex-1 md:max-w-sm" />
        <Skeleton className="h-11 w-40" />
        <Skeleton className="h-11 w-28" />
      </div>
      {layout === "list" ? (
        <div className="divide-y overflow-hidden rounded-xl border bg-card">
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} className="flex min-h-14 items-center gap-3 px-3 py-2 md:px-4">
              <Skeleton className="size-3 rounded-full" />
              <div className="grid flex-1 gap-1.5">
                <Skeleton className="h-4 w-1/2" />
                <Skeleton className="h-3 w-1/3" />
              </div>
              <Skeleton className="hidden h-6 w-20 rounded-full sm:block" />
            </div>
          ))}
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-32" />
          ))}
        </div>
      )}
    </LoadingArea>
  );
}
