"use client";

import { SmilePlus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { toggleCommentReaction } from "@/app/(app)/my-tasks/nudge-actions";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { groupReactions, REACTION_EMOJI, type CommentReaction } from "@/lib/nudges";
import { cn } from "@/lib/utils";

/** 👍 2 · ❤️ 1 · [🙂+] under a task comment. Tap a chip to add or take back yours. */
export function CommentReactions({
  commentId,
  kind,
  reactions,
  meId,
  canReact,
  onChanged,
}: {
  commentId: string;
  kind: "task" | "general";
  reactions?: CommentReaction[];
  meId: string;
  canReact: boolean;
  onChanged: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const groups = groupReactions(reactions, meId);
  if (!groups.length && !canReact) return null;

  async function toggle(emoji: string) {
    setOpen(false);
    setBusy(true);
    const res = await toggleCommentReaction(commentId, kind, emoji);
    setBusy(false);
    if (!res.ok) return void toast.error(res.error);
    onChanged();
  }

  return (
    <div className="mt-1 flex flex-wrap items-center gap-1">
      {groups.map((g) => {
        const who = g.names.join(", ");
        return (
          <button
            key={g.emoji}
            type="button"
            disabled={!canReact || busy}
            title={who}
            aria-label={`${g.emoji} ${g.count}: ${who}${canReact ? (g.mine ? ". Press to take yours back" : ". Press to add yours") : ""}`}
            aria-pressed={g.mine}
            onClick={() => void toggle(g.emoji)}
            className={cn(
              "inline-flex h-9 items-center gap-1 rounded-full border px-2.5 text-sm tabular-nums disabled:cursor-default",
              g.mine ? "border-primary/50 bg-primary/10 font-semibold text-primary" : "bg-background hover:bg-accent",
            )}
          >
            <span aria-hidden>{g.emoji}</span>
            <span aria-hidden>{g.count}</span>
          </button>
        );
      })}
      {canReact && (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <button
              type="button"
              disabled={busy}
              aria-label="React with an emoji"
              className="flex size-9 items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <SmilePlus className="size-4" aria-hidden />
            </button>
          </PopoverTrigger>
          <PopoverContent className="grid w-auto grid-cols-4 gap-1 p-1.5" align="start">
            {REACTION_EMOJI.map((e) => (
              <button key={e} type="button" onClick={() => void toggle(e)} className="flex size-11 items-center justify-center rounded-lg text-xl hover:bg-accent" aria-label={`React ${e}`}>
                {e}
              </button>
            ))}
          </PopoverContent>
        </Popover>
      )}
      {groups.length > 0 && (
        <span aria-hidden className="w-full text-xs text-muted-foreground md:w-auto">
          {[...new Set(groups.flatMap((g) => g.names))].slice(0, 3).join(", ")}
          {new Set(groups.flatMap((g) => g.names)).size > 3 ? ` and ${new Set(groups.flatMap((g) => g.names)).size - 3} more` : ""}
        </span>
      )}
    </div>
  );
}
