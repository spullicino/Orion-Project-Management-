"use server";

import { revalidatePath } from "next/cache";
import { getCurrentProfile, requireActiveProfile, requireRole } from "@/lib/auth/session";
import { queuePush } from "@/lib/notify/queue";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/rate-limit";
import { fullName } from "@/lib/utils";
import { maxBytesFor } from "@/lib/validation/projects";
import { generalCommentEditSchema, generalCommentSchema, generalTaskCreateSchema, generalTaskPatchSchema, quickProjectTaskSchema } from "@/lib/validation/general-tasks";
import type { GeneralTask, GeneralTaskComment, GeneralCommentFile } from "@/types/general-tasks";
import type { Json } from "@/types/database";

type Result<T = undefined> = { ok: true; data?: T } | { ok: false; error: string };
const fail = (error: string): { ok: false; error: string } => ({ ok: false, error: /does not exist|schema cache/.test(error) ? "Run database update 0026 first." : error });

/** General tasks I'm on or gave out (administrators: `all` lists every one). */
export async function loadGeneralTasks(all = false): Promise<Result<GeneralTask[]>> {
  await requireActiveProfile();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_general_tasks", { p_all: all });
  if (error) return fail(error.message);
  return { ok: true, data: (data ?? []) as unknown as GeneralTask[] };
}

/** Managers and administrators: create a general task and give it to colleagues. */
export async function createGeneralTask(input: unknown): Promise<Result<{ id: string }>> {
  const me = await requireRole("manager");
  const parsed = generalTaskCreateSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Please check the task");
  const d = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("general_tasks")
    .insert({
      ...(d.id ? { id: d.id } : {}),
      title: d.title,
      description: d.description || null,
      client_id: d.client_id || null,
      due_date: d.due_date || null,
      priority: d.priority,
      created_by: me.id,
      ...(d.checklist.length ? { checklist: d.checklist.map((text) => ({ text, done: false })) as unknown as Json } : {}),
    })
    .select("id")
    .single();
  // Already made (a double tap, or a retry after the answer was lost): the same task, not a second one.
  if (error?.code === "23505" && d.id && /general_tasks_pkey/.test(error.message)) return { ok: true, data: { id: d.id } };
  if (error || !data) return fail(error?.message ?? "Couldn't create the task");
  const { error: aErr } = await supabase.from("general_task_assignees").insert([...new Set(d.assignee_ids)].map((user_id) => ({ task_id: data.id, user_id })));
  if (aErr) return fail(aErr.message);
  queuePush();
  revalidatePath("/my-tasks");
  return { ok: true, data: { id: data.id } };
}

/** Change a general task. Assignees may change status and checklist; the creator everything. */
export async function updateGeneralTask(id: string, patch: unknown): Promise<Result> {
  await requireActiveProfile();
  const parsed = generalTaskPatchSchema.safeParse(patch);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Please check the task");
  const { checklist, ...rest } = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("general_tasks")
    .update({ ...rest, ...(checklist ? { checklist: checklist as unknown as Json } : {}) })
    .eq("id", id)
    .select("id");
  if (error) return fail(error.message);
  if (!data?.length) return fail("You can't change this task.");
  queuePush();
  revalidatePath("/my-tasks");
  return { ok: true };
}

/** Creator / administrator: set exactly who the task is for. */
export async function setGeneralTaskAssignees(id: string, userIds: string[]): Promise<Result> {
  await requireRole("manager");
  if (!userIds.length) return fail("Choose who should do it");
  const supabase = await createClient();
  const { data: current, error } = await supabase.from("general_task_assignees").select("user_id").eq("task_id", id);
  if (error) return fail(error.message);
  const now = new Set((current ?? []).map((r) => r.user_id));
  const want = new Set(userIds);
  const add = [...want].filter((u) => !now.has(u));
  const remove = [...now].filter((u) => !want.has(u));
  if (add.length) {
    const { error: e } = await supabase.from("general_task_assignees").insert(add.map((user_id) => ({ task_id: id, user_id })));
    if (e) return fail(e.message);
  }
  if (remove.length) {
    const { error: e } = await supabase.from("general_task_assignees").delete().eq("task_id", id).in("user_id", remove);
    if (e) return fail(e.message);
  }
  queuePush();
  revalidatePath("/my-tasks");
  return { ok: true };
}

export async function deleteGeneralTask(id: string): Promise<Result> {
  await requireActiveProfile();
  const supabase = await createClient();
  const { data, error } = await supabase.from("general_tasks").delete().eq("id", id).select("id");
  if (error) return fail(error.message);
  if (!data?.length) return fail("Only the person who created this task can delete it.");
  revalidatePath("/my-tasks");
  return { ok: true };
}

export async function loadGeneralTaskComments(taskId: string): Promise<Result<GeneralTaskComment[]>> {
  await requireActiveProfile();
  const supabase = await createClient();
  // edited_at and files come with database update 0053; before it, comments load without them.
  const query = (cols: string) => supabase.from("general_task_comments").select(cols).eq("task_id", taskId).order("created_at");
  type Row = { id: string; body: string; created_at: string; author_id: string | null; mentions?: string[]; edited_at?: string | null };
  let { data, error } = await query("id, body, created_at, author_id, mentions, edited_at").overrideTypes<Row[], { merge: false }>();
  if (error && /edited_at|mentions/.test(error.message)) ({ data, error } = await query("id, body, created_at, author_id").overrideTypes<Row[], { merge: false }>());
  if (error) return fail(error.message);
  const ids = [...new Set((data ?? []).map((c) => c.author_id).filter((x): x is string => !!x))];
  const [{ data: people }, { data: files }] = await Promise.all([
    ids.length ? supabase.from("profiles").select("id, first_name, last_name, email").in("id", ids) : Promise.resolve({ data: [] as { id: string; first_name: string | null; last_name: string | null; email: string }[] }),
    supabase.from("general_task_comment_files").select("id, comment_id, file_name, mime_type, uploaded_by, created_at").eq("task_id", taskId).order("created_at"),
  ]);
  const names = new Map((people ?? []).map((p) => [p.id, fullName(p)]));
  return {
    ok: true,
    data: (data ?? []).map((c) => ({
      ...c,
      author_name: (c.author_id && names.get(c.author_id)) || "Someone",
      files: (files ?? []).filter((f) => f.comment_id === c.id) as GeneralCommentFile[],
    })),
  };
}

/** People who can be tagged with @ on a General task (empty before database update 0052). */
export async function generalTaskCommentPeople(taskId: string): Promise<{ id: string; name: string }[]> {
  if (!/^[0-9a-f-]{36}$/i.test(taskId)) return [];
  const supabase = await createClient();
  const me = await getCurrentProfile(); // staff only (tender-only / external: nobody)
  if (!me) return [];
  const { data } = await supabase.rpc("general_task_comment_people", { p_task: taskId });
  return (data ?? []).filter((p) => p.user_id !== me.id).map((p) => ({ id: p.user_id, name: fullName(p) }));
}

export async function addGeneralTaskComment(input: unknown): Promise<Result<{ id: string }>> {
  const me = await requireActiveProfile();
  const parsed = generalCommentSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Write a comment");
  const supabase = await createClient();
  const tagged = [...new Set(parsed.data.mentions ?? [])];
  const { data, error } = await supabase
    .from("general_task_comments")
    .insert({ task_id: parsed.data.task_id, body: parsed.data.body, author_id: me.id, ...(tagged.length ? { mentions: tagged } : {}) })
    .select("id")
    .single();
  if (error) return fail(/mentions/.test(error.message) ? "Tagging people needs database update 0052 — ask your administrator, or send it without the @." : error.message);
  queuePush();
  return { ok: true, data: { id: data.id } };
}

/** Edits your own comment on a General task (database update 0053). */
export async function editGeneralTaskComment(input: unknown): Promise<Result> {
  await requireActiveProfile();
  const parsed = generalCommentEditSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Write a comment");
  const supabase = await createClient();
  const { id, body, mentions } = parsed.data;
  const { data, error } = await supabase.from("general_task_comments").update({ body, mentions: [...new Set(mentions)] }).eq("id", id).select("id");
  if (error) return fail(/permission denied|mentions/.test(error.message) ? "Editing comments needs database update 0053 — ask your administrator." : error.message);
  if (!data?.length) return fail(UPDATE_0053_OR_NOT_YOURS);
  queuePush();
  return { ok: true };
}

const UPDATE_0053_OR_NOT_YOURS = "You can only edit your own comments. (If this is yours, database update 0053 is needed — ask your administrator.)";

/** Deletes a comment (yours, or any as an administrator) and its files. */
export async function deleteGeneralTaskComment(id: string): Promise<Result> {
  await requireActiveProfile();
  if (!UUID.test(id)) return fail("Invalid request");
  const supabase = await createClient();
  const { data: files } = await supabase.from("general_task_comment_files").select("storage_path").eq("comment_id", id);
  const { data, error } = await supabase.from("general_task_comments").delete().eq("id", id).select("id");
  if (error) return fail(error.message);
  if (!data?.length) return fail("You can only delete your own comments.");
  if (files?.length) await supabase.storage.from("project-files").remove(files.map((f) => f.storage_path));
  return { ok: true };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const safeFileName = (name: string) =>
  name
    .normalize("NFKD")
    .replace(/[^\w.\- ]+/g, "")
    .replace(/\s+/g, "-")
    .slice(-120) || "file";

/** A one-time address to upload a file to your comment on a General task. */
export async function createGeneralFileUpload(input: { taskId: string; commentId: string; fileName: string; size: number; contentType: string }): Promise<Result<{ path: string; signedUrl: string }>> {
  const me = await requireActiveProfile();
  if (!UUID.test(input.taskId) || !UUID.test(input.commentId)) return fail("Invalid request");
  if (!(input.size > 0) || input.size > maxBytesFor(input.contentType ?? "")) return fail(input.contentType?.startsWith("video/") ? "Videos can be up to 200 MB — try a shorter clip." : "Files can be up to 25 MB.");
  if (!(await rateLimit("upload", me.id))) return fail("Too many uploads. Please wait a few minutes.");
  const supabase = await createClient();
  const path = `general/${input.taskId}/${input.commentId}/${crypto.randomUUID()}-${safeFileName(input.fileName)}`;
  const { data, error } = await supabase.storage.from("project-files").createSignedUploadUrl(path);
  if (error || !data) return fail("Files on General task comments need database update 0053 — ask your administrator.");
  return { ok: true, data: { path: data.path, signedUrl: data.signedUrl } };
}

/** Records an uploaded file on your comment. */
export async function saveGeneralFile(input: { taskId: string; commentId: string; path: string; fileName: string; size: number; contentType: string }): Promise<Result> {
  const me = await requireActiveProfile();
  if (!UUID.test(input.taskId) || !UUID.test(input.commentId) || !input.path.startsWith(`general/${input.taskId}/${input.commentId}/`)) return fail("Invalid file");
  const supabase = await createClient();
  const { error } = await supabase.from("general_task_comment_files").insert({
    comment_id: input.commentId,
    task_id: input.taskId,
    storage_path: input.path,
    file_name: input.fileName.slice(0, 255) || "file",
    mime_type: input.contentType.slice(0, 120) || null,
    size_bytes: input.size,
    uploaded_by: me.id,
  });
  if (error) {
    await supabase.storage.from("project-files").remove([input.path]);
    return fail(/does not exist|schema cache/.test(error.message) ? "Files on General task comments need database update 0053 — ask your administrator." : error.message);
  }
  return { ok: true };
}

/** Removes one file from a comment (the uploader, or an administrator). The comment stays. */
export async function deleteGeneralFile(id: string): Promise<Result> {
  await requireActiveProfile();
  if (!UUID.test(id)) return fail("Invalid file");
  const supabase = await createClient();
  const { data, error } = await supabase.from("general_task_comment_files").delete().eq("id", id).select("storage_path");
  if (error) return fail(error.message);
  if (!data?.length) return fail("You can only remove files you added.");
  await supabase.storage.from("project-files").remove([data[0].storage_path]);
  return { ok: true };
}

/**
 * Managers and administrators: add a task to a project straight from My Tasks
 * (same as adding it on the project's Board), with due date, priority and people.
 */
export async function createProjectTaskQuick(input: unknown): Promise<Result<{ id: string; project_id: string }>> {
  const me = await requireRole("manager");
  const parsed = quickProjectTaskSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Please check the task");
  const d = parsed.data;
  const supabase = await createClient();
  const { data: group } = await supabase.from("groups").select("id").eq("id", d.group_id).eq("project_id", d.project_id).maybeSingle();
  if (!group) return fail("Choose a group in that project.");
  const [{ data: last }, { data: firstLabel }] = await Promise.all([
    supabase.from("tasks").select("position").eq("group_id", d.group_id).order("position", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("status_labels").select("id").eq("project_id", d.project_id).order("position").limit(1).maybeSingle(),
  ]);
  const { data, error } = await supabase
    .from("tasks")
    .insert({
      ...(d.id ? { id: d.id } : {}),
      project_id: d.project_id,
      group_id: d.group_id,
      title: d.title,
      description: d.description || null,
      due_date: d.due_date || null,
      priority: d.priority,
      created_by: me.id,
      position: (last?.position ?? 0) + 1,
      status_id: firstLabel?.id ?? null,
    })
    .select("id")
    .single();
  if (error?.code === "23505" && d.id && /tasks_pkey/.test(error.message)) return { ok: true, data: { id: d.id, project_id: d.project_id } };
  if (error || !data) return fail(error?.message ?? "Couldn't add the task");
  if (d.checklist.length) await supabase.from("task_checklist_items").insert(d.checklist.map((title, position) => ({ task_id: data.id, title, position })));
  if (d.assignee_ids.length) {
    const { error: aErr } = await supabase
      .from("task_assignees")
      .insert([...new Set(d.assignee_ids)].map((user_id) => ({ task_id: data.id, user_id, assigned_by: me.id })));
    if (aErr) return fail(aErr.message);
    queuePush();
  }
  revalidatePath(`/projects/${d.project_id}`, "layout");
  revalidatePath("/my-tasks");
  return { ok: true, data: { id: data.id, project_id: d.project_id } };
}
