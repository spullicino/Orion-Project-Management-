import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BoardProvider } from "@/components/board/board-context";
import { ProjectTabs } from "@/components/board/project-tabs";
import { RealtimeRefresh } from "@/components/board/realtime-refresh";
import { TaskDrawer } from "@/components/board/task-drawer";
import { ProjectHeader } from "@/components/projects/project-header";
import { DatabaseUpdateNotice } from "@/components/database-update-notice";
import { DatabaseUpdateNeeded } from "@/lib/data/db-errors";
import { can, hasRole } from "@/lib/auth/roles";
import { requireActiveProfile } from "@/lib/auth/session";
import { getBoard } from "@/lib/data/projects";

/** The badge next to the project name (nothing for Active). Words from lib/status.ts. */

export default async function ProjectLayout({ children, params }: { children: React.ReactNode; params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const me = await requireActiveProfile();
  let board: Awaited<ReturnType<typeof getBoard>>;
  try {
    board = await getBoard(projectId);
  } catch (e) {
    if (e instanceof DatabaseUpdateNeeded) return <DatabaseUpdateNotice isAdmin={me.role === "admin"} />;
    throw e;
  }
  if (!board) notFound();

  const isMember = board.members.some((m) => m.user_id === me.id);
  const canManage = hasRole(me.role, "manager");
  const perms = {
    canManage,
    // Technicians on the project see the tasks and comment on them; managers and administrators change them.
    canEdit: canManage,
    canComment: canManage || (me.role === "technician" && isMember),
    meId: me.id,
    role: me.role,
  };
  const p = board.project;
  const canPost = can.postDailyUpdate(me.role) && (canManage || isMember);

  return (
    <BoardProvider board={board} perms={perms}>
      <RealtimeRefresh projectId={p.id} />
      <div className="mb-3">
        <Link href={p.is_template ? "/projects?view=templates" : "/projects"} className="inline-flex h-11 items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" aria-hidden /> {p.is_template ? "Templates" : "All projects"}
        </Link>
      </div>
      <ProjectHeader canPost={canPost} />
      {!perms.canEdit && (
        <p className="mb-4 rounded-lg bg-muted px-3 py-2 text-sm text-muted-foreground">
          {perms.canComment ? "You can view the tasks and comment on them. Managers change them." : "You can view this project but not change it."}
        </p>
      )}
      <ProjectTabs projectId={p.id} canManage={canManage} />
      {children}
      <TaskDrawer />
    </BoardProvider>
  );
}
