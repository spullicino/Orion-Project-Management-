"use client";

import { usePathname } from "next/navigation";
import { BoardSkeleton, KanbanSkeleton, ProjectHeaderSkeleton } from "@/components/board/board-skeleton";
import { LoadingArea, Skeleton } from "@/components/ui/skeleton";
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
  // The projects list.
  return (
    <LoadingArea label="Loading projects" kind="projects">
      <Skeleton className="mb-2 h-9 w-40" />
      <Skeleton className="mb-6 h-11 w-full max-w-md" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-32" />
        ))}
      </div>
    </LoadingArea>
  );
}
