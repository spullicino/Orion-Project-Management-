"use client";

import { BellRing, Hourglass, Loader2, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { nudgeComment, stopWaiting } from "@/app/(app)/my-tasks/nudge-actions";
import { FILES_ONLY } from "@/components/comments/comment-files";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { canNudgeAgain, waitedFor, type WaitingComment } from "@/lib/nudges";
import { cn } from "@/lib/utils";

/** Home → "Waiting for a reply": my comments nobody has answered yet, oldest first. */
export function WaitingHome({ items, nowMs, limit = 3 }: { items: WaitingComment[]; nowMs: number; limit?: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const [gone, setGone] = useState<string[]>([]);
  const list = items.filter((w) => !gone.includes(w.comment_id));
  if (!list.length) return null;
  const shown = all ? list : list.slice(0, limit);

  return (
    <Card>
      <CardContent className="grid gap-3 p-4 md:p-5">
        <div className="flex items-center gap-3">
          <Hourglass className="size-6 shrink-0 text-primary" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="block text-lg font-semibold leading-tight">Waiting for a reply</span>
            <span className="block text-sm text-muted-foreground">
              {list.length === 1 ? "1 comment" : `${list.length} comments`} nobody has answered yet
            </span>
          </span>
        </div>
        <ul className="grid divide-y overflow-hidden rounded-xl border">
          {shown.map((w) => {
            const again = canNudgeAgain(w, nowMs);
            const days = (nowMs - Date.parse(w.created_at)) / 86_400_000;
            return (
              <li key={w.comment_id} className="flex items-start gap-2 p-3">
                <Link href={w.link} className="grid min-w-0 flex-1 gap-0.5 hover:underline">
                  <span className="min-w-0 truncate font-medium">{w.task_title}</span>
                  <span className="min-w-0 truncate text-sm text-muted-foreground">
                    {w.project_name ?? "General task"}
                    {w.people ? ` · to ${w.people}` : ""}
                  </span>
                  <span className="line-clamp-2 text-sm">“{w.body === FILES_ONLY ? "A file" : w.body}”</span>
                  <span className={cn("text-xs", days >= 2 ? "font-semibold text-amber-700 dark:text-amber-400" : "text-muted-foreground")}>
                    Waiting {waitedFor(w.created_at, nowMs)}
                    {w.nudge_count > 0 && w.nudged_at ? ` · nudged ${waitedFor(w.nudged_at, nowMs)} ago` : ""}
                    {w.remind_at && !w.auto_sent_at ? " · reminder set" : ""}
                  </span>
                </Link>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-11 md:h-9"
                    disabled={!!busy || !again || !w.people}
                    title={!w.people ? "Nobody to nudge — tag someone in the comment" : again ? "Remind them you're waiting" : "You can nudge again tomorrow"}
                    onClick={async () => {
                      setBusy(w.comment_id);
                      const res = await nudgeComment(w.comment_id);
                      setBusy(null);
                      if (!res.ok) return void toast.error(res.error);
                      toast.success("Nudge sent");
                      router.refresh();
                    }}
                  >
                    {busy === w.comment_id ? <Loader2 className="animate-spin" aria-hidden /> : <BellRing aria-hidden />}
                    {again ? "Nudge" : "Nudged"}
                  </Button>
                  <button
                    type="button"
                    aria-label={`Stop waiting for a reply on ${w.task_title}`}
                    title="Stop waiting (take it off this list)"
                    disabled={!!busy}
                    className="flex size-11 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground md:size-9"
                    onClick={async () => {
                      setGone((g) => [...g, w.comment_id]);
                      const res = await stopWaiting(w.comment_id);
                      if (!res.ok) {
                        setGone((g) => g.filter((x) => x !== w.comment_id));
                        return void toast.error(res.error);
                      }
                      toast.success("Taken off the list");
                    }}
                  >
                    <X className="size-4" aria-hidden />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
        {list.length > limit && (
          <button type="button" onClick={() => setAll(!all)} className="min-h-11 justify-self-start text-sm font-medium text-primary hover:underline">
            {all ? "Show fewer" : `See all ${list.length}`}
          </button>
        )}
      </CardContent>
    </Card>
  );
}
