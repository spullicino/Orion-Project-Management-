"use server";

import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { maltaToday, parseBody, resolveRelDate, type ProjectBody } from "@/lib/templates/model";
import { z } from "zod";
import { hasRole } from "@/lib/auth/roles";
import { getCurrentProfile, requireActiveProfile, requireRole } from "@/lib/auth/session";
import { rateLimit } from "@/lib/rate-limit";
import { queuePush } from "@/lib/notify/queue";
import { createClient } from "@/lib/supabase/server";
import {
  copyTaskSchema,
  maxBytesFor,
  checklistItemSchema,
  clientSchema,
  commentEditSchema,
  commentSchema,
  createProjectSchema,
  customColumnSchema,
  groupSchema,
  hiddenColumnsSchema,
  labelSchema,
  newTaskSchema,
  projectSchema,
  taskPatchSchema,
} from "@/lib/validation/projects";
import type { TaskDetail } from "@/types/board";

export type Result<T = undefined> = { ok: true; data?: T; message?: string } | { ok: false; error: string };

const uuid = z.string().uuid();
const fail = (error: string): Result<never> => ({ ok: false, error });
const firstIssue = (e: z.ZodError) => e.issues[0]?.message ?? "Please check the form";

/** Turns database errors into plain language. */
function friendly(message: string) {
  if (/managers_only/.test(message)) return "Managers-only tasks need database update 0055 — ask your administrator.";
  if (/row-level security|permission denied/i.test(message)) return "You don't have permission to do that.";
  if (/duplicate key/i.test(message)) return "That already exists.";
  if (/violates foreign key/i.test(message)) return "Something this refers to no longer exists. Refresh and try again.";
  if (/due_date.*start_date|end_date.*start_date|check constraint/i.test(message)) return "Please check the dates: the end can't be before the start.";
  return message;
}

function refreshProject(projectId: string) {
  revalidatePath(`/projects/${projectId}`, "layout");
  revalidatePath("/projects");
  revalidatePath("/my-tasks");
}

async function taskProjectId(supabase: Awaited<ReturnType<typeof createClient>>, taskId: string) {
  const { data } = await supabase.from("tasks").select("project_id").eq("id", taskId).maybeSingle();
  return data?.project_id ?? null;
}

// ---------------------------------------------------------------------------
// Projects
// ---------------------------------------------------------------------------

async function resolveClientId(
  supabase: Awaited<ReturnType<typeof createClient>>,
  v: { client_id?: string | null; customer_id?: string | null; new_client_name?: string | null },
  userId: string,
) {
  // "+ New customer…": it goes on the one customer list (database update 0070).
  if (v.new_client_name) {
    const { data, error } = await supabase.rpc("add_customer", { p_name: v.new_client_name, p_kind: "company" });
    if (!error && data?.[0]) return data[0].client_id;
    const { data: made, error: e2 } = await supabase.from("clients").insert({ name: v.new_client_name, created_by: userId }).select("id").single();
    if (e2) throw new Error(friendly(e2.message));
    return made.id;
  }
  if (v.customer_id !== undefined) {
    if (!v.customer_id) return null;
    if (v.customer_id.startsWith("cl:")) return v.customer_id.slice(3);
    const { data, error } = await supabase.rpc("customer_client", { p_customer: v.customer_id });
    if (error || !data) throw new Error(friendly(error?.message ?? "Couldn't use that customer"));
    return data;
  }
  return v.client_id ?? null;
}

/** The same id for the same thing every time (project + position): building from a template can be retried safely. */
function stableId(seed: string) {
  const h = createHash("sha256").update(seed).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${((parseInt(h[16], 16) & 3) | 8).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/**
 * Sections and tasks from a project template (Prompt 21). Dates are counted from the project's start.
 * People are only put on tasks if they're on the project; otherwise the task is left unassigned. Every row
 * has an id worked out from the project, so a retry after a lost answer never adds anything twice.
 */
async function buildFromTemplate(supabase: Awaited<ReturnType<typeof createClient>>, projectId: string, templateId: string, start: string, members: Set<string>, meId: string) {
  const { data: tpl } = await supabase.from("templates").select("kind, body, archived_at").eq("id", templateId).maybeSingle();
  if (!tpl || tpl.kind !== "project" || tpl.archived_at) throw new Error("That template isn't available any more — the project was made without it.");
  const p = parseBody("project", tpl.body);
  if (!p.ok) throw new Error(p.error);
  const body = p.body as ProjectBody;
  const { data: firstLabel } = await supabase.from("status_labels").select("id").eq("project_id", projectId).order("position").limit(1).maybeSingle();
  const groups = body.sections.map((s, i) => ({ id: stableId(`${projectId}:g:${i}`), project_id: projectId, name: s.name, color: s.color ?? "#6366f1", position: i + 1 }));
  if (groups.length) {
    const { error } = await supabase.from("groups").upsert(groups, { onConflict: "id", ignoreDuplicates: true });
    if (error) throw new Error(friendly(error.message));
  }
  const tasks = body.sections.flatMap((s, i) =>
    s.tasks.map((t, k) => ({
      id: stableId(`${projectId}:t:${i}:${k}`),
      project_id: projectId,
      group_id: groups[i].id,
      title: t.title,
      description: t.description || null,
      priority: t.priority,
      start_date: resolveRelDate(t.start, start),
      due_date: resolveRelDate(t.due, start),
      position: k + 1,
      status_id: firstLabel?.id ?? null,
      created_by: meId,
    })),
  );
  if (tasks.length) {
    const { error } = await supabase.from("tasks").upsert(tasks, { onConflict: "id", ignoreDuplicates: true });
    if (error) throw new Error(friendly(error.message));
  }
  const lines = body.sections.flatMap((s, i) => s.tasks.map((t, k) => ({ t, taskId: stableId(`${projectId}:t:${i}:${k}`) })));
  const steps = lines.flatMap(({ t, taskId }) => t.checklist.map((title, position) => ({ id: stableId(`${taskId}:c:${position}`), task_id: taskId, title, position })));
  if (steps.length) await supabase.from("task_checklist_items").upsert(steps, { onConflict: "id", ignoreDuplicates: true });
  const who = lines.filter(({ t }) => t.assignee_id && members.has(t.assignee_id)).map(({ t, taskId }) => ({ task_id: taskId, user_id: t.assignee_id!, assigned_by: meId }));
  if (who.length) {
    await supabase.from("task_assignees").upsert(who, { onConflict: "task_id,user_id", ignoreDuplicates: true });
    queuePush();
  }
}

export async function createProject(input: unknown): Promise<Result<{ id: string }>> {
  const me = await requireRole("manager");
  const parsed = createProjectSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const v = parsed.data;
  const supabase = await createClient();

  try {
    // Already made by an earlier try (double tap, or the answer was lost): finish that one, never make a second.
    if (v.id) {
      const { data: same } = await supabase.from("projects").select("id, created_by").eq("id", v.id).maybeSingle();
      if (same) {
        if (same.created_by !== me.id) return fail("Couldn't create the project. Try again.");
        const members = [...new Set(v.member_ids)].filter((id) => id !== me.id);
        if (members.length) await supabase.from("project_members").upsert(members.map((user_id) => ({ project_id: v.id!, user_id, added_by: me.id })), { ignoreDuplicates: true });
        if (v.template_id) await buildFromTemplate(supabase, v.id, v.template_id, v.start_date ?? maltaToday(), new Set([me.id, ...members]), me.id);
        revalidatePath("/projects");
        return { ok: true, data: { id: v.id } };
      }
    }
    const clientId = await resolveClientId(supabase, v, me.id);
    let projectId: string;

    if (v.source_id) {
      const { data, error } = await supabase.rpc("duplicate_project", {
        p_source: v.source_id,
        p_name: v.name,
        p_as_template: false,
        p_start_date: v.start_date ?? null,
        p_client_id: clientId,
      });
      if (error) return fail(friendly(error.message));
      projectId = data as string;
      await supabase
        .from("projects")
        .update({ code: v.code, color: v.color, description: v.description, end_date: v.end_date ?? undefined })
        .eq("id", projectId);
    } else {
      const { data, error } = await supabase
        .from("projects")
        .insert({
          ...(v.id ? { id: v.id } : {}),
          name: v.name,
          code: v.code,
          description: v.description,
          client_id: clientId,
          start_date: v.start_date ?? null,
          end_date: v.end_date ?? null,
          color: v.color,
          created_by: me.id,
        })
        .select("id")
        .single();
      if (error) return fail(friendly(error.message));
      projectId = data.id;
      // From a template: its own sections instead of the default three.
      if (!v.template_id)
        await supabase.from("groups").insert([
          { project_id: projectId, name: "Planning", color: "#6366f1", position: 1 },
          { project_id: projectId, name: "In progress", color: "#f59e0b", position: 2 },
          { project_id: projectId, name: "Done", color: "#22c55e", position: 3 },
        ]);
    }

    const members = [...new Set(v.member_ids)].filter((id) => id !== me.id);
    if (members.length) {
      await supabase
        .from("project_members")
        .upsert(members.map((user_id) => ({ project_id: projectId, user_id, added_by: me.id })), { ignoreDuplicates: true });
    }
    if (v.template_id && !v.source_id) await buildFromTemplate(supabase, projectId, v.template_id, v.start_date ?? maltaToday(), new Set([me.id, ...members]), me.id);
    revalidatePath("/projects");
    return { ok: true, data: { id: projectId } };
  } catch (e) {
    return fail((e as Error).message);
  }
}

export async function updateProject(projectId: string, input: unknown): Promise<Result> {
  const me = await requireRole("manager");
  if (!uuid.safeParse(projectId).success) return fail("Invalid project");
  const parsed = projectSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const v = parsed.data;
  const supabase = await createClient();
  try {
    const clientId = await resolveClientId(supabase, v, me.id);
    const { error } = await supabase
      .from("projects")
      .update({
        name: v.name,
        code: v.code,
        description: v.description,
        client_id: clientId,
        start_date: v.start_date ?? null,
        end_date: v.end_date ?? null,
        color: v.color,
        status: v.status,
      })
      .eq("id", projectId);
    if (error) return fail(friendly(error.message));
  } catch (e) {
    return fail((e as Error).message);
  }
  refreshProject(projectId);
  return { ok: true, message: "Project saved" };
}

export async function setHiddenColumns(projectId: string, columns: unknown): Promise<Result> {
  await requireRole("manager");
  const parsed = hiddenColumnsSchema.safeParse(columns);
  if (!uuid.safeParse(projectId).success || !parsed.success) return fail("Invalid request");
  const supabase = await createClient();
  const { error } = await supabase.from("projects").update({ hidden_columns: parsed.data }).eq("id", projectId);
  if (error) return fail(friendly(error.message));
  refreshProject(projectId);
  return { ok: true };
}

export async function saveAsTemplate(projectId: string, name: string): Promise<Result<{ id: string }>> {
  await requireRole("manager");
  const n = z.string().trim().min(1, "Give the template a name").max(160).safeParse(name);
  if (!uuid.safeParse(projectId).success) return fail("Invalid project");
  if (!n.success) return fail(firstIssue(n.error));
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("duplicate_project", { p_source: projectId, p_name: n.data, p_as_template: true });
  if (error) return fail(friendly(error.message));
  revalidatePath("/projects");
  return { ok: true, data: { id: data as string }, message: "Template saved" };
}

export async function deleteProject(projectId: string): Promise<Result> {
  await requireRole("admin");
  if (!uuid.safeParse(projectId).success) return fail("Invalid project");
  const supabase = await createClient();
  const { error, count } = await supabase.from("projects").delete({ count: "exact" }).eq("id", projectId);
  if (error) return fail(friendly(error.message));
  if (!count) return fail("You don't have permission to do that.");
  revalidatePath("/projects");
  return { ok: true, message: "Project deleted" };
}

export async function addMembers(projectId: string, userIds: string[]): Promise<Result> {
  const me = await requireRole("manager");
  const ids = z.array(uuid).min(1).max(200).safeParse(userIds);
  if (!uuid.safeParse(projectId).success || !ids.success) return fail("Choose at least one person");
  const supabase = await createClient();
  const { error } = await supabase
    .from("project_members")
    .upsert(ids.data.map((user_id) => ({ project_id: projectId, user_id, added_by: me.id })), { ignoreDuplicates: true });
  if (error) return fail(friendly(error.message));
  refreshProject(projectId);
  return { ok: true, message: ids.data.length === 1 ? "Person added" : "People added" };
}

export async function removeMember(projectId: string, userId: string): Promise<Result> {
  await requireRole("manager");
  if (!uuid.safeParse(projectId).success || !uuid.safeParse(userId).success) return fail("Invalid request");
  const supabase = await createClient();
  const { error } = await supabase.from("project_members").delete().eq("project_id", projectId).eq("user_id", userId);
  if (error) return fail(friendly(error.message));
  refreshProject(projectId);
  return { ok: true, message: "Removed from project" };
}

// ---------------------------------------------------------------------------
// Status labels & custom columns (managers)
// ---------------------------------------------------------------------------

export async function saveLabel(projectId: string, labelId: string | null, input: unknown): Promise<Result> {
  await requireRole("manager");
  const parsed = labelSchema.safeParse(input);
  if (!uuid.safeParse(projectId).success) return fail("Invalid project");
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const supabase = await createClient();
  if (labelId) {
    const { error } = await supabase.from("status_labels").update(parsed.data).eq("id", labelId).eq("project_id", projectId);
    if (error) return fail(friendly(error.message));
  } else {
    const { data: last } = await supabase
      .from("status_labels")
      .select("position")
      .eq("project_id", projectId)
      .order("position", { ascending: false })
      .limit(1)
      .maybeSingle();
    const { error } = await supabase
      .from("status_labels")
      .insert({ ...parsed.data, project_id: projectId, position: (last?.position ?? -1) + 1 });
    if (error) return fail(friendly(error.message));
  }
  refreshProject(projectId);
  return { ok: true };
}

export async function deleteLabel(projectId: string, labelId: string): Promise<Result> {
  await requireRole("manager");
  if (!uuid.safeParse(labelId).success) return fail("Invalid request");
  const supabase = await createClient();
  const { count } = await supabase.from("status_labels").select("id", { count: "exact", head: true }).eq("project_id", projectId);
  if ((count ?? 0) <= 1) return fail("A project needs at least one status.");
  const { error } = await supabase.from("status_labels").delete().eq("id", labelId).eq("project_id", projectId);
  if (error) return fail(friendly(error.message));
  refreshProject(projectId);
  return { ok: true, message: "Status removed. Tasks that used it now have no status." };
}

export async function addCustomColumn(input: unknown): Promise<Result> {
  await requireRole("manager");
  const parsed = customColumnSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const supabase = await createClient();
  const { count } = await supabase
    .from("project_columns")
    .select("id", { count: "exact", head: true })
    .eq("project_id", parsed.data.project_id);
  const { error } = await supabase.from("project_columns").insert({ ...parsed.data, position: count ?? 0 });
  if (error) return fail(friendly(error.message));
  refreshProject(parsed.data.project_id);
  return { ok: true, message: "Column added" };
}

export async function deleteCustomColumn(projectId: string, columnId: string): Promise<Result> {
  await requireRole("manager");
  if (!uuid.safeParse(columnId).success) return fail("Invalid request");
  const supabase = await createClient();
  const { error } = await supabase.from("project_columns").delete().eq("id", columnId).eq("project_id", projectId);
  if (error) return fail(friendly(error.message));
  refreshProject(projectId);
  return { ok: true, message: "Column removed" };
}

// ---------------------------------------------------------------------------
// Groups (managers)
// ---------------------------------------------------------------------------

export async function createGroup(input: unknown): Promise<Result> {
  await requireRole("manager");
  const parsed = groupSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const supabase = await createClient();
  const { data: last } = await supabase
    .from("groups")
    .select("position")
    .eq("project_id", parsed.data.project_id)
    .order("position", { ascending: false })
    .limit(1)
    .maybeSingle();
  const { error } = await supabase.from("groups").insert({
    project_id: parsed.data.project_id,
    name: parsed.data.name,
    color: parsed.data.color ?? "#64748b",
    position: (last?.position ?? 0) + 1,
  });
  if (error) return fail(friendly(error.message));
  refreshProject(parsed.data.project_id);
  return { ok: true };
}

export async function updateGroup(groupId: string, input: { name?: string; color?: string; collapsed?: boolean; position?: number }): Promise<Result> {
  await requireRole("manager");
  const parsed = z
    .object({
      name: z.string().trim().min(1).max(120).optional(),
      color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
      collapsed: z.boolean().optional(),
      position: z.number().finite().optional(),
    })
    .safeParse(input);
  if (!uuid.safeParse(groupId).success || !parsed.success) return fail("Invalid request");
  const supabase = await createClient();
  const { data, error } = await supabase.from("groups").update(parsed.data).eq("id", groupId).select("project_id").single();
  if (error) return fail(friendly(error.message));
  refreshProject(data.project_id);
  return { ok: true };
}

export async function deleteGroup(groupId: string): Promise<Result> {
  await requireRole("manager");
  if (!uuid.safeParse(groupId).success) return fail("Invalid request");
  const supabase = await createClient();
  const { data, error } = await supabase.from("groups").delete().eq("id", groupId).select("project_id").single();
  if (error) return fail(friendly(error.message));
  refreshProject(data.project_id);
  return { ok: true, message: "Group and its tasks deleted" };
}

// ---------------------------------------------------------------------------
// Tasks (technicians on their projects, managers everywhere — enforced by RLS)
// ---------------------------------------------------------------------------

export async function createTask(input: unknown): Promise<Result<{ id: string }>> {
  const me = await requireActiveProfile();
  if (!hasRole(me.role, "technician")) return fail("You don't have permission to do that.");
  const parsed = newTaskSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const supabase = await createClient();
  const [{ data: last }, { data: firstLabel }] = await Promise.all([
    supabase
      .from("tasks")
      .select("position")
      .eq("group_id", parsed.data.group_id)
      .order("position", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("status_labels")
      .select("id")
      .eq("project_id", parsed.data.project_id)
      .order("position")
      .limit(1)
      .maybeSingle(),
  ]);
  const { checklist, ...row } = parsed.data;
  const { data, error } = await supabase
    .from("tasks")
    .insert({ ...row, created_by: me.id, position: (last?.position ?? 0) + 1, status_id: firstLabel?.id ?? null })
    .select("id")
    .single();
  // Already added (a double tap, or a retry after a lost answer): the same task, not a second one.
  if (error?.code === "23505" && row.id && /tasks_pkey/.test(error.message)) return { ok: true, data: { id: row.id } };
  if (error) return fail(friendly(error.message));
  if (checklist?.length) await supabase.from("task_checklist_items").insert(checklist.map((title, position) => ({ task_id: data.id, title, position })));
  refreshProject(parsed.data.project_id);
  return { ok: true, data: { id: data.id } };
}

export async function updateTask(taskId: string, patch: unknown): Promise<Result> {
  const me = await requireActiveProfile();
  if (!hasRole(me.role, "technician")) return fail("You don't have permission to do that.");
  if (!uuid.safeParse(taskId).success) return fail("Invalid task");
  const parsed = taskPatchSchema.safeParse(patch);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const supabase = await createClient();

  const values = { ...parsed.data };
  if (values.custom_values) {
    // Merge with existing values so two people editing different columns don't overwrite each other.
    const { data: current } = await supabase.from("tasks").select("custom_values").eq("id", taskId).maybeSingle();
    values.custom_values = { ...((current?.custom_values as Record<string, string | number | null>) ?? {}), ...values.custom_values };
  }
  const { data, error } = await supabase.from("tasks").update(values).eq("id", taskId).select("project_id");
  if (error) return fail(friendly(error.message));
  if (!data?.length) return fail("You don't have permission to change this task.");
  refreshProject(data[0].project_id);
  if (values.status_id !== undefined) queuePush();
  return { ok: true };
}

export async function markTaskDone(taskId: string, done: boolean): Promise<Result> {
  await requireActiveProfile();
  if (!uuid.safeParse(taskId).success) return fail("Invalid task");
  const supabase = await createClient();
  const projectId = await taskProjectId(supabase, taskId);
  if (!projectId) return fail("Task not found");
  const { data: label } = await supabase
    .from("status_labels")
    .select("id")
    .eq("project_id", projectId)
    .eq("is_done", done)
    .order("position")
    .limit(1)
    .maybeSingle();
  if (!label) return fail(done ? "This project has no “done” status." : "This project has no open status.");
  return updateTask(taskId, done ? { status_id: label.id } : { status_id: label.id, progress: 0 });
}

export async function deleteTask(taskId: string): Promise<Result> {
  await requireRole("manager");
  if (!uuid.safeParse(taskId).success) return fail("Invalid task");
  const supabase = await createClient();
  const { data, error } = await supabase.from("tasks").delete().eq("id", taskId).select("project_id");
  if (error) return fail(friendly(error.message));
  if (!data?.length) return fail("You don't have permission to delete this task.");
  refreshProject(data[0].project_id);
  return { ok: true, message: "Task deleted" };
}

export async function setTaskAssignee(taskId: string, userId: string, assigned: boolean): Promise<Result> {
  const me = await requireActiveProfile();
  if (!uuid.safeParse(taskId).success || !uuid.safeParse(userId).success) return fail("Invalid request");
  if (!hasRole(me.role, "manager") && userId !== me.id) return fail("Only managers can assign other people.");
  const supabase = await createClient();
  const { error } = assigned
    ? await supabase.from("task_assignees").upsert({ task_id: taskId, user_id: userId, assigned_by: me.id }, { ignoreDuplicates: true })
    : await supabase.from("task_assignees").delete().eq("task_id", taskId).eq("user_id", userId);
  if (error) return fail(friendly(error.message));
  const projectId = await taskProjectId(supabase, taskId);
  if (projectId) refreshProject(projectId);
  if (assigned) queuePush();
  return { ok: true };
}

export async function setDependency(taskId: string, dependsOnId: string, add: boolean): Promise<Result> {
  await requireRole("manager");
  if (!uuid.safeParse(taskId).success || !uuid.safeParse(dependsOnId).success) return fail("Invalid request");
  if (taskId === dependsOnId) return fail("A task can't depend on itself.");
  const supabase = await createClient();
  if (add) {
    // Refuse simple loops (A waits for B while B waits for A).
    const { data: reverse } = await supabase
      .from("task_dependencies")
      .select("task_id")
      .eq("task_id", dependsOnId)
      .eq("depends_on_task_id", taskId)
      .maybeSingle();
    if (reverse) return fail("That would make the two tasks wait for each other.");
  }
  const { error } = add
    ? await supabase.from("task_dependencies").upsert({ task_id: taskId, depends_on_task_id: dependsOnId }, { ignoreDuplicates: true })
    : await supabase.from("task_dependencies").delete().eq("task_id", taskId).eq("depends_on_task_id", dependsOnId);
  if (error) return fail(friendly(error.message));
  const projectId = await taskProjectId(supabase, taskId);
  if (projectId) refreshProject(projectId);
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Task drawer: details, checklist, comments, attachments
// ---------------------------------------------------------------------------

export async function getTaskDetail(taskId: string): Promise<Result<TaskDetail>> {
  await requireActiveProfile();
  if (!uuid.safeParse(taskId).success) return fail("Invalid task");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_task_detail", { p_task: taskId });
  if (error) return fail(friendly(error.message));
  if (!data) return fail("This task doesn't exist or you don't have access to it.");
  return { ok: true, data: data as unknown as TaskDetail };
}

export async function addChecklistItem(input: unknown): Promise<Result> {
  await requireActiveProfile();
  const parsed = checklistItemSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const supabase = await createClient();
  const { error } = await supabase.from("task_checklist_items").insert({ ...parsed.data, position: Date.now() / 1000 });
  if (error) return fail(friendly(error.message));
  const projectId = await taskProjectId(supabase, parsed.data.task_id);
  if (projectId) refreshProject(projectId);
  return { ok: true };
}

export async function updateChecklistItem(itemId: string, patch: { is_done?: boolean; title?: string }): Promise<Result> {
  await requireActiveProfile();
  const parsed = z.object({ is_done: z.boolean().optional(), title: z.string().trim().min(1).max(300).optional() }).safeParse(patch);
  if (!uuid.safeParse(itemId).success || !parsed.success) return fail("Invalid request");
  const supabase = await createClient();
  const { data, error } = await supabase.from("task_checklist_items").update(parsed.data).eq("id", itemId).select("task_id");
  if (error) return fail(friendly(error.message));
  if (!data?.length) return fail("You don't have permission to change this.");
  const projectId = await taskProjectId(supabase, data[0].task_id);
  if (projectId) refreshProject(projectId);
  return { ok: true };
}

export async function deleteChecklistItem(itemId: string): Promise<Result> {
  await requireActiveProfile();
  if (!uuid.safeParse(itemId).success) return fail("Invalid request");
  const supabase = await createClient();
  const { data, error } = await supabase.from("task_checklist_items").delete().eq("id", itemId).select("task_id");
  if (error) return fail(friendly(error.message));
  if (data?.[0]) {
    const projectId = await taskProjectId(supabase, data[0].task_id);
    if (projectId) refreshProject(projectId);
  }
  return { ok: true };
}

export async function addComment(input: unknown): Promise<Result<{ id: string }>> {
  const me = await requireActiveProfile();
  const parsed = commentSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const supabase = await createClient();
  const { task_id, body, mentions } = parsed.data;
  const tagged = [...new Set(mentions ?? [])];
  // mentions only when someone is tagged, so comments still work before database update 0052.
  const { data, error } = await supabase
    .from("comments")
    .insert({ task_id, body, author_id: me.id, ...(tagged.length ? { mentions: tagged } : {}) })
    .select("id")
    .single();
  if (error) return fail(/mentions/.test(error.message) ? "Tagging people needs database update 0052 — ask your administrator, or send it without the @." : friendly(error.message));
  queuePush();
  const projectId = await taskProjectId(supabase, parsed.data.task_id);
  if (projectId) refreshProject(projectId);
  return { ok: true, data: { id: data.id } };
}

/** Edits your own comment: the text and who is tagged (database update 0053 marks it edited). */
export async function editComment(input: unknown): Promise<Result> {
  await requireActiveProfile();
  const parsed = commentEditSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const supabase = await createClient();
  const { id, body, mentions } = parsed.data;
  const { data, error } = await supabase
    .from("comments")
    .update({ body, mentions: [...new Set(mentions)] })
    .eq("id", id)
    .select("task_id");
  if (error) return fail(/mentions/.test(error.message) ? "Editing comments needs database updates 0052 and 0053 — ask your administrator." : friendly(error.message));
  if (!data?.length) return fail("You can only edit your own comments.");
  queuePush();
  const projectId = await taskProjectId(supabase, data[0].task_id);
  if (projectId) refreshProject(projectId);
  return { ok: true };
}

/** People who can be tagged with @ in a task's comments (empty before database update 0052). */
export async function taskCommentPeople(taskId: string): Promise<{ id: string; name: string }[]> {
  if (!z.string().uuid().safeParse(taskId).success) return [];
  const supabase = await createClient();
  const me = await getCurrentProfile(); // staff only (tender-only / external: nobody)
  if (!me) return [];
  const { data } = await supabase.rpc("task_comment_people", { p_task: taskId });
  return (data ?? []).filter((p) => p.user_id !== me.id).map((p) => ({ id: p.user_id, name: `${p.first_name ?? ""} ${p.last_name ?? ""}`.trim() || p.email }));
}

/** Deletes a comment and the files attached to it (database update 0049). */
export async function deleteComment(commentId: string): Promise<Result> {
  await requireActiveProfile();
  if (!uuid.safeParse(commentId).success) return fail("Invalid request");
  const supabase = await createClient();
  const { data: files } = await supabase.from("attachments").select("storage_path").eq("comment_id", commentId);
  const { data, error } = await supabase.from("comments").delete().eq("id", commentId).select("task_id");
  if (error) return fail(friendly(error.message));
  if (!data?.length) return fail("You can only delete your own comments.");
  if (files?.length) await supabase.storage.from("project-files").remove(files.map((f) => f.storage_path));
  return { ok: true };
}

const safeFileName = (name: string) =>
  name
    .normalize("NFKD")
    .replace(/[^\w.\- ]+/g, "")
    .replace(/\s+/g, "-")
    .slice(-120) || "file";

export async function createAttachmentUpload(input: { taskId: string; fileName: string; size: number; contentType: string }): Promise<Result<{ path: string; token: string; signedUrl: string }>> {
  const me = await requireActiveProfile();
  if (!uuid.safeParse(input.taskId).success) return fail("Invalid task");
  if (!(input.size > 0) || input.size > maxBytesFor(input.contentType ?? "")) return fail(input.contentType?.startsWith("video/") ? "Videos can be up to 200 MB — try a shorter clip." : "Files can be up to 25 MB.");
  if (!(await rateLimit("upload", me.id))) return fail("Too many uploads. Please wait a few minutes.");
  const supabase = await createClient();
  const projectId = await taskProjectId(supabase, input.taskId);
  if (!projectId) return fail("Task not found");
  const path = `${projectId}/tasks/${input.taskId}/${crypto.randomUUID()}-${safeFileName(input.fileName)}`;
  const { data, error } = await supabase.storage.from("project-files").createSignedUploadUrl(path);
  if (error || !data) return fail("You can't upload files to this project.");
  return { ok: true, data: { path: data.path, token: data.token, signedUrl: data.signedUrl } };
}

export async function saveAttachment(input: { taskId: string; path: string; fileName: string; size: number; contentType: string; commentId?: string | null }): Promise<Result> {
  const me = await requireActiveProfile();
  if (!uuid.safeParse(input.taskId).success) return fail("Invalid task");
  const supabase = await createClient();
  const projectId = await taskProjectId(supabase, input.taskId);
  if (!projectId || !input.path.startsWith(`${projectId}/tasks/${input.taskId}/`)) return fail("Invalid file");
  const { error } = await supabase.from("attachments").insert({
    task_id: input.taskId,
    storage_path: input.path,
    file_name: input.fileName.slice(0, 255),
    mime_type: input.contentType.slice(0, 120) || null,
    size_bytes: input.size,
    uploaded_by: me.id,
    ...(input.commentId && uuid.safeParse(input.commentId).success ? { comment_id: input.commentId } : {}),
  });
  if (error) return fail(/comment_id/.test(error.message) ? "Run database update 0049 first." : friendly(error.message));
  refreshProject(projectId);
  return { ok: true };
}

export async function getAttachmentUrl(attachmentId: string): Promise<Result<{ url: string }>> {
  await requireActiveProfile();
  if (!uuid.safeParse(attachmentId).success) return fail("Invalid file");
  const supabase = await createClient();
  const { data: att } = await supabase.from("attachments").select("storage_path, file_name").eq("id", attachmentId).maybeSingle();
  if (!att) return fail("File not found");
  const { data, error } = await supabase.storage
    .from("project-files")
    .createSignedUrl(att.storage_path, 60 * 10, { download: att.file_name });
  if (error || !data) return fail("Couldn't open the file.");
  return { ok: true, data: { url: data.signedUrl } };
}

export async function deleteAttachment(attachmentId: string): Promise<Result> {
  await requireActiveProfile();
  if (!uuid.safeParse(attachmentId).success) return fail("Invalid file");
  const supabase = await createClient();
  const { data, error } = await supabase.from("attachments").delete().eq("id", attachmentId).select("storage_path, task_id");
  if (error) return fail(friendly(error.message));
  if (!data?.length) return fail("You can only delete files you uploaded.");
  await supabase.storage.from("project-files").remove([data[0].storage_path]);
  const projectId = await taskProjectId(supabase, data[0].task_id);
  if (projectId) refreshProject(projectId);
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Clients (managers)
// ---------------------------------------------------------------------------

export async function saveClient(clientId: string | null, input: unknown): Promise<Result<{ id: string }>> {
  const me = await requireRole("manager");
  const parsed = clientSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const supabase = await createClient();
  const { data, error } = clientId
    ? await supabase.from("clients").update(parsed.data).eq("id", clientId).select("id").single()
    : await supabase.from("clients").insert({ ...parsed.data, created_by: me.id }).select("id").single();
  if (error) return fail(friendly(error.message));
  revalidatePath("/clients");
  return { ok: true, data: { id: data.id }, message: "Client saved" };
}

export async function deleteClient(clientId: string): Promise<Result> {
  await requireRole("admin");
  if (!uuid.safeParse(clientId).success) return fail("Invalid request");
  const supabase = await createClient();
  const { error } = await supabase.from("clients").delete().eq("id", clientId);
  if (error) return fail(friendly(error.message));
  revalidatePath("/clients");
  return { ok: true, message: "Client deleted" };
}

export type CopyTarget = { id: string; name: string; color: string; groups: { id: string; name: string }[] };

/** Projects the current user can add tasks to (for "Copy to other projects"), with their groups. */
export async function loadCopyTargets(excludeProjectId: string): Promise<Result<CopyTarget[]>> {
  const me = await requireActiveProfile();
  if (!hasRole(me.role, "technician")) return { ok: true, data: [] };
  const supabase = await createClient();
  const [{ data: projects, error }, { data: memberships }] = await Promise.all([
    supabase.from("projects").select("id, name, color, status").eq("is_template", false).neq("status", "archived").order("name"),
    supabase.from("project_members").select("project_id").eq("user_id", me.id),
  ]);
  if (error) return fail(friendly(error.message));
  const mine = new Set((memberships ?? []).map((m) => m.project_id));
  // Managers and admins can add tasks to every project they can see; technicians only to projects they're on.
  const editable = (projects ?? []).filter((p) => p.id !== excludeProjectId && (hasRole(me.role, "manager") || mine.has(p.id)));
  if (!editable.length) return { ok: true, data: [] };
  const { data: groups } = await supabase
    .from("groups")
    .select("id, name, project_id, position")
    .in("project_id", editable.map((p) => p.id))
    .order("position");
  return {
    ok: true,
    data: editable.map((p) => ({
      id: p.id,
      name: p.name,
      color: p.color,
      groups: (groups ?? []).filter((g) => g.project_id === p.id).map((g) => ({ id: g.id, name: g.name })),
    })),
  };
}

/** Copies a task into other projects (see migration 0018 for what is and isn't copied). */
export async function copyTask(taskId: string, input: unknown): Promise<Result<{ project_id: string; task_id: string }[]>> {
  const me = await requireActiveProfile();
  if (!hasRole(me.role, "technician")) return fail("You don't have permission to do that.");
  if (!uuid.safeParse(taskId).success) return fail("Invalid task");
  const parsed = copyTaskSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("copy_task_to_projects", { p_task: taskId, p_targets: parsed.data.targets });
  if (error) {
    if (/function .* does not exist|schema cache/i.test(error.message)) return fail("Copying tasks needs the latest database update (ask your administrator).");
    return fail(friendly(error.message));
  }
  const copied = (data ?? []) as { project_id: string; task_id: string }[];
  for (const c of copied) refreshProject(c.project_id);
  queuePush(); // owners on the other projects are told they have a task
  return { ok: true, data: copied };
}

const needsUpdate = (m: string) => /function .* does not exist|schema cache/i.test(m);

/** Moves a task within (or into) a group: before another task, or to the end. */
export async function moveTask(taskId: string, groupId: string, beforeId: string | null): Promise<Result> {
  await requireActiveProfile();
  if (![taskId, groupId].every((x) => uuid.safeParse(x).success) || (beforeId && !uuid.safeParse(beforeId).success)) return fail("Invalid task");
  const supabase = await createClient();
  const { error } = await supabase.rpc("move_task", { p_task: taskId, p_group: groupId, p_before: beforeId });
  if (error) return fail(needsUpdate(error.message) ? "Reordering tasks needs the latest database update (ask your administrator)." : friendly(error.message));
  const projectId = await taskProjectId(supabase, taskId);
  if (projectId) refreshProject(projectId);
  return { ok: true };
}

const insertSchema = z.object({
  where: z.enum(["above", "below"]),
  title: z.string().trim().min(1, "Give the task a name").max(300),
  start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  rewire: z.boolean().default(true),
}).refine((v) => !v.start_date || !v.due_date || v.due_date >= v.start_date, { message: "The due date can't be before the start date." });

/** Adds a task right above or below another one (and keeps linked tasks in a chain). */
export async function insertTaskAt(anchorId: string, input: unknown): Promise<Result<{ id: string }>> {
  const me = await requireActiveProfile();
  if (!hasRole(me.role, "technician")) return fail("You don't have permission to do that.");
  if (!uuid.safeParse(anchorId).success) return fail("Invalid task");
  const parsed = insertSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const v = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("insert_task_at", {
    p_anchor: anchorId,
    p_where: v.where,
    p_title: v.title,
    p_start: v.start_date ?? null,
    p_due: v.due_date ?? null,
    p_rewire: v.rewire,
  });
  if (error) return fail(needsUpdate(error.message) ? "Inserting tasks needs the latest database update (ask your administrator)." : friendly(error.message));
  const projectId = await taskProjectId(supabase, anchorId);
  if (projectId) refreshProject(projectId);
  return { ok: true, data: { id: data as unknown as string } };
}

/**
 * Moves a group up/down one place, to the top/bottom, or (dragging) just before another
 * group — `{ before: id }`, or `{ before: null }` for the end.
 */
export async function moveGroup(groupId: string, to: "up" | "down" | "top" | "bottom" | { before: string | null }): Promise<Result> {
  await requireRole("manager");
  const valid = typeof to === "object" ? to.before === null || uuid.safeParse(to.before).success : ["up", "down", "top", "bottom"].includes(to);
  if (!uuid.safeParse(groupId).success || !valid) return fail("Invalid request");
  const supabase = await createClient();
  const { data: g } = await supabase.from("groups").select("project_id").eq("id", groupId).maybeSingle();
  if (!g) return fail("Group not found");
  const { data: all, error } = await supabase.from("groups").select("id, position, created_at").eq("project_id", g.project_id).order("position").order("created_at");
  if (error) return fail(friendly(error.message));
  const ids = (all ?? []).map((x) => x.id);
  const from = ids.indexOf(groupId);
  if (from === -1) return fail("Group not found");
  ids.splice(from, 1);
  let target: number;
  if (typeof to === "object") {
    const at = to.before ? ids.indexOf(to.before) : -1;
    target = at === -1 ? ids.length : at;
  } else target = to === "top" ? 0 : to === "bottom" ? ids.length : to === "up" ? Math.max(0, from - 1) : Math.min(ids.length, from + 1);
  if (target === from) return { ok: true };
  ids.splice(target, 0, groupId);
  // Number them 1, 2, 3… and save only the ones whose place changed.
  for (const [i, id] of ids.entries()) {
    const before = all!.find((x) => x.id === id)!;
    if (Number(before.position) === i + 1) continue;
    const { data: updated, error: upErr } = await supabase.from("groups").update({ position: i + 1 }).eq("id", id).select("id");
    if (upErr) return fail(friendly(upErr.message));
    if (!updated?.length) return fail("You can't change the groups on this project.");
  }
  refreshProject(g.project_id);
  return { ok: true };
}

const duplicateSchema = z.object({ group_id: uuid, keep_dates: z.boolean().default(true) });

/**
 * Duplicate a task in the same project: same details, checklist (unticked), people,
 * priority, internal and repeat settings; status and progress start fresh; comments and
 * files aren't copied. Placed right below the original (or at the end of another group).
 */
export async function duplicateTask(taskId: string, input: unknown): Promise<Result<{ id: string }>> {
  const me = await requireActiveProfile();
  if (!hasRole(me.role, "technician")) return fail("You don't have permission to do that.");
  if (!uuid.safeParse(taskId).success) return fail("Invalid task");
  const parsed = duplicateSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const supabase = await createClient();
  const { data: src } = await supabase.from("tasks").select("id, project_id, group_id, title, position").eq("id", taskId).maybeSingle();
  if (!src) return fail("Task not found");
  const { data, error } = await supabase.rpc("copy_task_to_projects", {
    p_task: taskId,
    p_targets: [{ project_id: src.project_id, group_id: parsed.data.group_id }],
  });
  if (error) {
    if (/function .* does not exist|schema cache/i.test(error.message)) return fail("Duplicating tasks needs the latest database update (ask your administrator).");
    return fail(friendly(error.message));
  }
  const newId = ((data ?? []) as { task_id: string }[])[0]?.task_id;
  if (!newId) return fail("Couldn't duplicate the task");

  const title = `${src.title} (copy)`.slice(0, 300);
  await supabase
    .from("tasks")
    .update(parsed.data.keep_dates ? { title } : { title, start_date: null, due_date: null, repeat_rule: null, repeat_until: null })
    .eq("id", newId);

  // Same group: put the copy straight below the original.
  if (parsed.data.group_id === src.group_id) {
    const { data: next } = await supabase
      .from("tasks")
      .select("id")
      .eq("group_id", src.group_id)
      .gt("position", src.position)
      .neq("id", newId)
      .order("position")
      .limit(1)
      .maybeSingle();
    await supabase.rpc("move_task", { p_task: newId, p_group: src.group_id, p_before: next?.id ?? null });
  }
  refreshProject(src.project_id);
  queuePush();
  return { ok: true, data: { id: newId } };
}

const variationSchema = z.object({
  project_id: uuid,
  source_id: uuid.nullable(),
  title: z.string().trim().max(250).optional(),
  reason: z.string().trim().min(1, "Say what the client wants changed").max(4000),
  requested_by: z.string().trim().max(160).optional(),
  requested_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal("")),
});

/** Managers: client change → a new linked VO-00n task in the "Variations" group (the original isn't touched). */
export async function createVariation(input: unknown): Promise<Result<{ id: string }>> {
  await requireRole("manager");
  const parsed = variationSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const v = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_variation", {
    p_project: v.project_id,
    p_source: v.source_id,
    p_title: v.title || null,
    p_reason: v.reason,
    p_requested_by: v.requested_by || null,
    p_requested_on: v.requested_on || null,
  });
  if (error) return fail(/function .* does not exist|schema cache|variation_/i.test(error.message) ? "Variations need database update 0030 (ask your administrator)." : friendly(error.message));
  refreshProject(v.project_id);
  queuePush();
  return { ok: true, data: { id: String(data) } };
}

const variationPatchSchema = z
  .object({
    variation_reason: z.string().trim().max(4000).nullable(),
    variation_requested_by: z.string().trim().max(160).nullable(),
    variation_requested_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
    variation_approval: z.enum(["pending", "approved", "rejected"]),
  })
  .partial();

/** Managers: what changed, who asked, when, and the client's approval. */
export async function updateVariation(taskId: string, patch: unknown): Promise<Result> {
  await requireRole("manager");
  if (!uuid.safeParse(taskId).success) return fail("Invalid task");
  const parsed = variationPatchSchema.safeParse(patch);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const supabase = await createClient();
  const { data, error } = await supabase.from("tasks").update(parsed.data).eq("id", taskId).not("variation_no", "is", null).select("project_id");
  if (error) return fail(friendly(error.message));
  if (!data?.length) return fail("You can't change this variation.");
  refreshProject(data[0].project_id);
  return { ok: true };
}
