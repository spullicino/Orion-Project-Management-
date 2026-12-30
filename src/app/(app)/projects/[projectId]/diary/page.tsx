import { Plus } from "lucide-react";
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

export const metadata: Metadata = { title: "Daily updates" };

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
      {canPost && (
        <Button asChild className="justify-self-start">
          <Link href={`/daily-update?project=${projectId}`}>
            <Plus aria-hidden /> Post today&apos;s update
          </Link>
        </Button>
      )}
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
        emptyText="No daily updates for this project yet."
      />
    </div>
  );
}
