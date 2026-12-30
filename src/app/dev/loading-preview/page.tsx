import { notFound } from "next/navigation";
import { BoardSkeleton, KanbanSkeleton } from "@/components/board/board-skeleton";
import { DevMain } from "@/dev/dev-main";

/** Development-only: the project loading screens — ?kind=board|kanban, ?shell=1. */
export default async function LoadingPreview({ searchParams }: { searchParams: Promise<{ kind?: string; shell?: string }> }) {
  if (process.env.NODE_ENV !== "development") notFound();
  const sp = await searchParams;
  const body = sp.kind === "kanban" ? <KanbanSkeleton withHeader /> : <BoardSkeleton withHeader />;
  return <DevMain shell={sp.shell === "1"}>{body}</DevMain>;
}
