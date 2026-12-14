"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireActiveProfile } from "@/lib/auth/session";
import { queuePush } from "@/lib/notify/queue";
import { createClient } from "@/lib/supabase/server";
import { REACTION_EMOJI, type CommentFollowup, type CommentReaction, type WaitingComment } from "@/lib/nudges";

type Result<T = undefined> = { ok: true; data?: T } | { ok: false; error: string };
const fail = (m: string): { ok: false; error: string } => ({
  ok: false,
  error: /does not exist|schema cache/.test(m) ? "Run database update 0060 first." : m,
});
const id = z.string().uuid();

/** Nudge the people tagged in my comment (or the task's people): "… is waiting for your reply". */
export async function nudgeComment(commentId: string): Promise<Result<{ told: number }>> {
  await requireActiveProfile();
  if (!id.safeParse(commentId).success) return fail("Comment not found");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("comment_nudge", { p_comment: commentId });
  if (error) return fail(error.message);
  queuePush();
  revalidatePath("/home");
  return { ok: true, data: { told: Number(data ?? 0) } };
}

/** "Remind them if there's no reply in N days" on my comment (0 = no reminder). */
export async function setCommentReminder(commentId: string, days: number): Promise<Result<{ remindAt: string | null }>> {
  await requireActiveProfile();
  const parsed = z.object({ commentId: id, days: z.number().int().min(0).max(30) }).safeParse({ commentId, days });
  if (!parsed.success) return fail("Choose between 1 and 30 days");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("comment_set_reminder", { p_comment: commentId, p_days: days });
  if (error) return fail(error.message);
  revalidatePath("/home");
  return { ok: true, data: { remindAt: (data as string | null) ?? null } };
}

/** Off the "Waiting for a reply" list, and no automatic reminder. */
export async function stopWaiting(commentId: string): Promise<Result> {
  await requireActiveProfile();
  if (!id.safeParse(commentId).success) return fail("Comment not found");
  const supabase = await createClient();
  const { error } = await supabase.rpc("comment_stop_waiting", { p_comment: commentId });
  if (error) return fail(error.message);
  revalidatePath("/home");
  return { ok: true };
}

/** Nudges and reminders on these comments (whoever can see the comment). */
export async function loadCommentFollowups(commentIds: string[]): Promise<Result<Record<string, CommentFollowup>>> {
  await requireActiveProfile();
  const ids = z.array(id).max(500).safeParse(commentIds);
  if (!ids.success) return fail("Comments not found");
  if (!ids.data.length) return { ok: true, data: {} };
  const supabase = await createClient();
  const list = ids.data.join(",");
  const { data, error } = await supabase
    .from("comment_followups")
    .select("task_comment_id, general_comment_id, nudged_at, nudge_count, remind_at, auto_sent_at, done_at")
    .or(`task_comment_id.in.(${list}),general_comment_id.in.(${list})`);
  if (error) return /does not exist|schema cache/.test(error.message) ? { ok: true, data: {} } : fail(error.message);
  const out: Record<string, CommentFollowup> = {};
  for (const r of data ?? []) {
    const key = r.task_comment_id ?? r.general_comment_id;
    if (key) out[key] = { nudged_at: r.nudged_at, nudge_count: r.nudge_count, remind_at: r.remind_at, auto_sent_at: r.auto_sent_at, done_at: r.done_at };
  }
  return { ok: true, data: out };
}

/** Home → "Waiting for a reply". */
export async function loadWaitingComments(): Promise<Result<WaitingComment[]>> {
  await requireActiveProfile();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_waiting_comments");
  if (error) return fail(error.message);
  return { ok: true, data: (data ?? []) as WaitingComment[] };
}

/** Emoji reactions on these comments (database update 0061; none before it). */
export async function loadCommentReactions(commentIds: string[]): Promise<Result<Record<string, CommentReaction[]>>> {
  await requireActiveProfile();
  const ids = z.array(id).max(500).safeParse(commentIds);
  if (!ids.success) return fail("Comments not found");
  if (!ids.data.length) return { ok: true, data: {} };
  const supabase = await createClient();
  const list = ids.data.join(",");
  const { data, error } = await supabase
    .from("comment_reactions")
    .select("task_comment_id, general_comment_id, user_id, emoji, created_at, profiles(first_name, last_name)")
    .or(`task_comment_id.in.(${list}),general_comment_id.in.(${list})`)
    .order("created_at");
  if (error) return /does not exist|schema cache|relationship/.test(error.message) ? { ok: true, data: {} } : fail(error.message);
  const out: Record<string, CommentReaction[]> = {};
  for (const r of data ?? []) {
    const key = r.task_comment_id ?? r.general_comment_id;
    if (!key) continue;
    const p = (Array.isArray(r.profiles) ? r.profiles[0] : r.profiles) as { first_name: string | null; last_name: string | null } | null;
    const name = [p?.first_name, p?.last_name].filter(Boolean).join(" ") || "Someone";
    (out[key] ??= []).push({ emoji: r.emoji, user_id: r.user_id, name });
  }
  return { ok: true, data: out };
}

/** Add my reaction, or take it back if I already reacted with that emoji. */
export async function toggleCommentReaction(commentId: string, kind: "task" | "general", emoji: string): Promise<Result<{ added: boolean }>> {
  const me = await requireActiveProfile();
  if (!id.safeParse(commentId).success || !(REACTION_EMOJI as readonly string[]).includes(emoji)) return fail("Choose a reaction");
  const supabase = await createClient();
  const column = kind === "task" ? "task_comment_id" : "general_comment_id";
  const { data: removed, error: delError } = await supabase
    .from("comment_reactions")
    .delete()
    .eq(column, commentId)
    .eq("user_id", me.id)
    .eq("emoji", emoji)
    .select("id");
  if (delError) return fail(delError.message);
  if (removed?.length) return { ok: true, data: { added: false } };
  const row: { task_comment_id?: string; general_comment_id?: string; user_id: string; emoji: string } = { user_id: me.id, emoji };
  if (kind === "task") row.task_comment_id = commentId;
  else row.general_comment_id = commentId;
  const { error } = await supabase.from("comment_reactions").insert(row);
  if (error) return fail(/row-level security/.test(error.message) ? "You can't react on this task." : error.message);
  queuePush();
  revalidatePath("/home");
  return { ok: true, data: { added: true } };
}
