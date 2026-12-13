"use client";

import { BellRing, Loader2, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { nudgeComment, setCommentReminder } from "@/app/(app)/my-tasks/nudge-actions";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { canNudgeAgain, REMIND_CHOICES, waitedFor, type CommentFollowup } from "@/lib/nudges";

const day = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Malta" }).format(new Date(iso));

/**
 * Under a comment: "Nudged 2× · 1 day ago" for everyone, and for its author — when
 * nobody has answered yet — the Nudge button and the pending reminder.
 */
export function CommentNudge({
  commentId,
  followup,
  canNudge,
  nowMs,
  onChanged,
}: {
  commentId: string;
  followup?: CommentFollowup;
  /** My latest comment and nobody has answered it. */
  canNudge: boolean;
  nowMs: number;
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState<"nudge" | "cancel" | null>(null);
  const nudged = (followup?.nudge_count ?? 0) > 0 && followup?.nudged_at;
  const reminder = canNudge && followup?.remind_at && !followup.auto_sent_at && !followup.done_at ? followup.remind_at : null;
  const autoSent = canNudge && followup?.remind_at && followup.auto_sent_at ? followup.auto_sent_at : null;
  const again = canNudgeAgain(followup, nowMs);
  if (!nudged && !canNudge) return null;

  return (
    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
      {nudged && (
        <span className="inline-flex items-center gap-1">
          <BellRing className="size-3.5" aria-hidden />
          Nudged{followup!.nudge_count > 1 ? ` ${followup!.nudge_count}×` : ""} · {waitedFor(followup!.nudged_at!, nowMs)} ago
        </span>
      )}
      {autoSent && <span>Reminder sent {waitedFor(autoSent, nowMs)} ago</span>}
      {reminder && (
        <span className="inline-flex items-center">
          Reminder {day(reminder)} if no reply
          <button
            type="button"
            aria-label="Cancel the reminder"
            disabled={!!busy}
            className="-my-3 flex size-9 items-center justify-center rounded-md hover:bg-accent hover:text-foreground"
            onClick={async () => {
              setBusy("cancel");
              const res = await setCommentReminder(commentId, 0);
              setBusy(null);
              if (!res.ok) return void toast.error(res.error);
              toast.success("Reminder cancelled");
              onChanged();
            }}
          >
            {busy === "cancel" ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <X className="size-3.5" aria-hidden />}
          </button>
        </span>
      )}
      {canNudge && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="ml-auto h-11 md:h-8"
          disabled={!!busy || !again}
          title={again ? "Remind them you're waiting for a reply" : "You can nudge again tomorrow"}
          onClick={async () => {
            setBusy("nudge");
            const res = await nudgeComment(commentId);
            setBusy(null);
            if (!res.ok) return void toast.error(res.error);
            toast.success(res.data!.told === 1 ? "Nudge sent" : `Nudge sent to ${res.data!.told} people`);
            onChanged();
          }}
        >
          {busy === "nudge" ? <Loader2 className="animate-spin" aria-hidden /> : <BellRing aria-hidden />}
          {again ? "Nudge" : "Nudged today"}
        </Button>
      )}
    </div>
  );
}

/** Under the comment box: "Remind them if no reply in …". */
export function RemindPicker({ value, onChange, disabled }: { value: number; onChange: (days: number) => void; disabled?: boolean }) {
  return (
    <NativeSelect
      aria-label="Remind them if there's no reply"
      className="h-11 text-muted-foreground md:h-9"
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(Number(e.target.value))}
    >
      {REMIND_CHOICES.map((c) => (
        <option key={c.days} value={c.days}>
          {c.label}
        </option>
      ))}
    </NativeSelect>
  );
}

/** After posting a comment with a reminder chosen. */
export async function saveReminderAfterPost(commentId: string, days: number) {
  if (!days) return;
  const res = await setCommentReminder(commentId, days);
  if (!res.ok) toast.error(`Comment posted, but the reminder wasn't set: ${res.error}`);
  else toast.success(`We'll remind them ${days === 7 ? "in a week" : days === 1 ? "tomorrow" : `in ${days} days`} if nobody replies`);
}
