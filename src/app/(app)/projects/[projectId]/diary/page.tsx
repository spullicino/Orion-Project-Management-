import { Camera, Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DiaryFeed } from "@/components/diary/diary-feed";
import { Button } from "@/components/ui/button";
import { can, hasRole } from "@/lib/auth/roles";
import { requireActiveProfile } from "@/lib/auth/session";
import { getDailyFeed } from "@/lib/data/diary";
import { getBoard } from "@/lib/data/projects";
import { formatDate } from "@/lib/utils";

export const metadata: Metadata = { title: "Diary" };

export default async function DiaryPage({ params, searchParams }: { params: Promise<{ projectId: string }>; searchParams: Promise<{ date?: string }> }) {
  const { projectId } = await params;
  // ?date=YYYY-MM-DD: one day only (e.g. opened from the Files tab).
  const { date: rawDate } = await searchParams;
  const date = rawDate && /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : null;
  const [me, board] = await Promise.all([requireActiveProfile(), getBoard(projectId).catch(() => null)]);
  if (!board) notFound();
  const updates = await getDailyFeed({ project: projectId, from: date, to: date, limit: 20 });
  const isMember = board.members.some((m) => m.user_id === me.id);
  const canPost = can.postDailyUpdate(me.role) && (hasRole(me.role, "manager") || isMember);
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2" data-diary-intro>
        <p className="min-w-0 flex-1 text-sm text-muted-foreground">
          <span className="font-semibold text-foreground">Diary</span> — everyone&apos;s past daily updates for this project, newest first.
          {canPost && " To post today's, tap + Update."}
        </p>
        {canPost && (
          <div className="flex gap-2">
            <Button asChild variant="outline">
              <Link href={`/daily-update?project=${projectId}&photo=1`} aria-label="Photo update">
                <Camera aria-hidden /> Photo
              </Link>
            </Button>
            <Button asChild data-diary-post>
              <Link href={`/daily-update?project=${projectId}`}>
                <Plus aria-hidden /> Update
              </Link>
            </Button>
          </div>
        )}
      </div>
      {date && (
        <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          Showing {formatDate(date)} only ·{" "}
          <Link href={`/projects/${projectId}/diary`} className="font-medium text-primary hover:underline">
            Show all days
          </Link>
        </p>
      )}
      <DiaryFeed
        key={date ?? "all"}
        initial={updates}
        baseQuery={{ project: projectId, from: date, to: date }}
        me={{ id: me.id, isManager: hasRole(me.role, "manager") }}
        people={board.members}
        emptyText="Nothing in the Diary yet — daily updates posted for this project appear here."
      />
    </div>
  );
}
