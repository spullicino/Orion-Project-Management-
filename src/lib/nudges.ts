/** Nudges on task comments and "Waiting for a reply" (database update 0060). */

export type CommentFollowup = {
  nudged_at: string | null;
  nudge_count: number;
  remind_at: string | null;
  auto_sent_at: string | null;
  done_at: string | null;
};

export type WaitingComment = {
  comment_id: string;
  kind: "task" | "general";
  task_id: string;
  task_title: string;
  project_id: string | null;
  project_name: string | null;
  body: string;
  created_at: string;
  link: string;
  people: string | null;
  nudged_at: string | null;
  nudge_count: number;
  remind_at: string | null;
  auto_sent_at: string | null;
};

/** Emoji reactions on comments (same set as Chats). */
export const REACTION_EMOJI = ["👍", "❤️", "😂", "😮", "🎉", "✅", "🙏", "👀"] as const;
export type CommentReaction = { emoji: string; user_id: string; name: string };

/** Reactions grouped for the chips: emoji, how many, who, and whether I'm one of them. */
export function groupReactions(list: CommentReaction[] | undefined, meId: string) {
  const out: { emoji: string; count: number; names: string[]; mine: boolean }[] = [];
  for (const r of list ?? []) {
    let g = out.find((x) => x.emoji === r.emoji);
    if (!g) out.push((g = { emoji: r.emoji, count: 0, names: [], mine: false }));
    g.count += 1;
    g.names.push(r.user_id === meId ? "You" : r.name);
    g.mine ||= r.user_id === meId;
  }
  return out;
}

/** The choices under the comment box. */
export const REMIND_CHOICES = [
  { days: 0, label: "No reminder" },
  { days: 1, label: "Remind them if no reply in 1 day" },
  { days: 2, label: "Remind them if no reply in 2 days" },
  { days: 7, label: "Remind them if no reply in 1 week" },
] as const;

const DAY = 86_400_000;

/** A nudge by hand is allowed once a day (matches the database: 20 hours). */
export function canNudgeAgain(f: Pick<CommentFollowup, "nudged_at" | "auto_sent_at"> | undefined, nowMs: number): boolean {
  const last = Math.max(f?.nudged_at ? Date.parse(f.nudged_at) : 0, f?.auto_sent_at ? Date.parse(f.auto_sent_at) : 0);
  return nowMs - last >= 20 * 3_600_000;
}

/** Answered = someone else commented on the task afterwards. */
export function isAnswered<C extends { id: string; author_id: string | null; created_at: string }>(comments: C[], c: C): boolean {
  const t = Date.parse(c.created_at);
  return comments.some((o) => o.id !== c.id && o.author_id && o.author_id !== c.author_id && Date.parse(o.created_at) > t);
}

/**
 * The comment the Nudge button goes on: my latest comment, when nobody has answered it
 * (a later comment by someone else, or someone else's reaction to it).
 */
export function nudgeableComment<C extends { id: string; author_id: string | null; created_at: string }>(
  comments: C[],
  meId: string,
  reactions: Record<string, { user_id: string }[]> = {},
): C | null {
  const mine = comments.filter((c) => c.author_id === meId).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0];
  if (!mine || isAnswered(comments, mine)) return null;
  return (reactions[mine.id] ?? []).some((r) => r.user_id !== meId) ? null : mine;
}

/** "2 days" / "5 hours" / "a few minutes" since a time. */
export function waitedFor(iso: string, nowMs: number): string {
  const ms = Math.max(0, nowMs - Date.parse(iso));
  const days = Math.floor(ms / DAY);
  if (days >= 1) return days === 1 ? "1 day" : `${days} days`;
  const hours = Math.floor(ms / 3_600_000);
  if (hours >= 1) return hours === 1 ? "1 hour" : `${hours} hours`;
  return "a few minutes";
}
