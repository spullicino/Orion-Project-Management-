"use server";

import { keepStaff } from "@/lib/access/account";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireActiveProfile } from "@/lib/auth/session";
import { listTemplates, templateRights } from "@/lib/data/templates";
import { createClient } from "@/lib/supabase/server";
import { maltaToday, parseBody, templateSaveSchema, toRelDate, type TemplateKind, type TemplateRow } from "@/lib/templates/model";
import type { Json } from "@/types/database";

type Result<T = undefined> = { ok: true; data?: T; message?: string } | { ok: false; error: string };
const uuid = z.string().uuid();
const NOT_READY = "Templates need database update 0074 — ask your administrator.";

function friendly(msg: string, name?: string): string {
  if (/relation .*templates.* does not exist|schema cache|Could not find the table/.test(msg)) return NOT_READY;
  if (/templates_(company|personal)_name/.test(msg)) return `There's already a template called "${name ?? "that"}" here — choose another name.`;
  if (/templates_no_record_keys/.test(msg)) return "Templates can't hold customers, sites, projects, dates, photos or files.";
  if (/duplicate it instead/.test(msg)) return "A template can't move between My templates and Company templates — duplicate it instead.";
  if (/row-level security|permission denied/.test(msg)) return "You can't change this template.";
  return "Couldn't save the template. Try again.";
}

const refresh = () => revalidatePath("/templates");

/**
 * Create or change a template. The id comes from the screen, so a double tap or a retry after a lost
 * answer saves it once. Company templates: managers/admins (and Aftersales managers for tickets).
 */
export async function saveTemplate(input: unknown): Promise<Result<{ id: string }>> {
  const me = await requireActiveProfile();
  const parsed = templateSaveSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Please check the template" };
  const v = parsed.data;
  const rights = (await templateRights(me))[v.kind];
  if (!rights.use) return { ok: false, error: "You can't make templates for this." };
  if (v.scope === "company" && !rights.company) return { ok: false, error: "Only managers can make company templates. Save it to My templates instead." };
  const body = parseBody(v.kind, v.body);
  if (!body.ok) return { ok: false, error: body.error };
  const supabase = await createClient();
  const { data: existing, error: readErr } = await supabase.from("templates").select("id, kind, scope").eq("id", v.id).maybeSingle();
  if (readErr) return { ok: false, error: friendly(readErr.message) };
  if (existing) {
    if (existing.kind !== v.kind || existing.scope !== v.scope) return { ok: false, error: friendly("duplicate it instead") };
    const { data, error } = await supabase.from("templates").update({ name: v.name, note: v.note, body: body.body as Json }).eq("id", v.id).select("id");
    if (error) return { ok: false, error: friendly(error.message, v.name) };
    if (!data?.length) return { ok: false, error: "You can't change this template." };
  } else {
    const { error } = await supabase.from("templates").insert({ id: v.id, kind: v.kind, scope: v.scope, owner_id: me.id, name: v.name, note: v.note, body: body.body as Json });
    if (error) {
      // The same id already saved (an earlier try whose answer was lost): that's fine.
      if (error.code === "23505" && /templates_pkey/.test(error.message)) return { ok: true, data: { id: v.id }, message: "Template saved" };
      return { ok: false, error: friendly(error.message, v.name) };
    }
  }
  refresh();
  return { ok: true, data: { id: v.id }, message: "Template saved" };
}

export async function renameTemplate(id: string, name: string): Promise<Result> {
  await requireActiveProfile();
  const n = z.string().trim().min(1, "Give the template a name").max(120).safeParse(name);
  if (!uuid.safeParse(id).success) return { ok: false, error: "Invalid template" };
  if (!n.success) return { ok: false, error: n.error.issues[0].message };
  const supabase = await createClient();
  const { data, error } = await supabase.from("templates").update({ name: n.data }).eq("id", id).select("id");
  if (error) return { ok: false, error: friendly(error.message, n.data) };
  if (!data?.length) return { ok: false, error: "You can't change this template." };
  refresh();
  return { ok: true, message: "Renamed" };
}

/** Archive (hidden from pickers; records already made are untouched) or bring back. */
export async function archiveTemplate(id: string, archived: boolean): Promise<Result> {
  await requireActiveProfile();
  if (!uuid.safeParse(id).success) return { ok: false, error: "Invalid template" };
  const supabase = await createClient();
  const { data, error } = await supabase.from("templates").update({ archived_at: archived ? new Date().toISOString() : null }).eq("id", id).select("id");
  if (error) return { ok: false, error: friendly(error.message) };
  if (!data?.length) return { ok: false, error: "You can't change this template." };
  refresh();
  return { ok: true, message: archived ? "Archived — it's no longer offered when creating" : "Back in use" };
}

/** A copy — to My templates, or (managers) to Company templates. Anyone who can see one can copy it for themselves. */
export async function duplicateTemplate(input: unknown): Promise<Result<{ id: string }>> {
  await requireActiveProfile();
  const v = z.object({ from: uuid, id: uuid, scope: z.enum(["personal", "company"]), name: z.string().trim().min(1).max(120) }).safeParse(input);
  if (!v.success) return { ok: false, error: "Please check the copy" };
  const supabase = await createClient();
  const { data: src } = await supabase.from("templates").select("kind, note, body").eq("id", v.data.from).maybeSingle();
  if (!src) return { ok: false, error: "That template isn't available." };
  return saveTemplate({ id: v.data.id, kind: src.kind, scope: v.data.scope, name: v.data.name, note: src.note, body: src.body });
}

/** For pickers when online (the /api/templates route serves the same for offline-safe loading). */
export async function loadTemplates(kind: TemplateKind): Promise<TemplateRow[]> {
  await requireActiveProfile();
  return listTemplates({ kind });
}

// ---------------------------------------------------------------------------------------------------------
// "Save as template" from a record: what would be kept is worked out here (read with the person's own
// access) and shown in the template editor for review before anything is saved. Never copied: customer,
// client, site, contact, project, real dates (only "+N days"), who did it, photos, files, comments,
// signatures, conversations, completed progress.

export async function templateFromRecord(kind: TemplateKind, id: string): Promise<Result<{ name: string; body: unknown }>> {
  const me = await requireActiveProfile();
  if (!uuid.safeParse(id).success) return { ok: false, error: "Invalid record" };
  if (!(await templateRights(me))[kind].use) return { ok: false, error: "You can't make templates for this." };
  const supabase = await createClient();
  const today = maltaToday();
  switch (kind) {
    case "task": {
      const { data: t } = await supabase.from("tasks").select("title, description, priority, due_date, id").eq("id", id).maybeSingle();
      if (!t) return { ok: false, error: "That task isn't available." };
      const [{ data: steps }, { data: who }] = await Promise.all([
        supabase.from("task_checklist_items").select("title").eq("task_id", id).order("position"),
        supabase.from("task_assignees").select("user_id").eq("task_id", id).limit(1),
      ]);
      return { ok: true, data: { name: t.title, body: { title: t.title, description: t.description ?? "", priority: t.priority, due: toRelDate(t.due_date, today), checklist: (steps ?? []).map((s) => s.title).slice(0, 50), assignee_id: who?.[0]?.user_id ?? null } } };
    }
    case "ticket": {
      const { data: t } = await supabase.from("as_tickets").select("subject, priority, category_id, assigned_to").eq("id", id).maybeSingle();
      if (!t) return { ok: false, error: "That ticket isn't available." };
      // The customer's messages are never copied (they're a conversation with a real client).
      return { ok: true, data: { name: t.subject, body: { subject: t.subject, report: "", priority: t.priority, category_id: t.category_id, assignee_id: t.assigned_to } } };
    }
    case "daily_update": {
      const { data: u } = await supabase.from("daily_updates").select("work_done, issues").eq("id", id).maybeSingle();
      if (!u) return { ok: false, error: "That update isn't available." };
      return { ok: true, data: { name: "My daily update", body: { work_done: u.work_done ?? "", issues: u.issues ?? "", materials: [] } } };
    }
    case "material_request": {
      const [{ data: r }, { data: items }] = await Promise.all([
        supabase.from("material_requests").select("number, urgent, delivery_note").eq("id", id).maybeSingle(),
        supabase.from("material_request_items").select("name, quantity, unit, note, product_id").eq("request_id", id).order("position"),
      ]);
      if (!r) return { ok: false, error: "That request isn't available." };
      return { ok: true, data: { name: `Request ${r.number} items`, body: { items: (items ?? []).map((i) => ({ name: i.name, quantity: Number(i.quantity), unit: i.unit, note: i.note ?? "", product_id: i.product_id })), urgent: !!r.urgent, delivery_note: r.delivery_note ?? "", needed_in: null } } };
    }
    case "project": {
      const { data: p } = await supabase.from("projects").select("name, description, color, start_date, end_date").eq("id", id).maybeSingle();
      if (!p) return { ok: false, error: "That project isn't available." };
      const [{ data: groups }, { data: tasks }] = await Promise.all([
        supabase.from("groups").select("id, name, color").eq("project_id", id).order("position"),
        supabase.from("tasks").select("id, group_id, title, description, priority, start_date, due_date, repeated_from").eq("project_id", id).order("position"),
      ]);
      const ids = (tasks ?? []).map((t) => t.id);
      const [{ data: steps }, { data: who }] = ids.length
        ? await Promise.all([
            supabase.from("task_checklist_items").select("task_id, title, position").in("task_id", ids).order("position"),
            supabase.from("task_assignees").select("task_id, user_id").in("task_id", ids),
          ])
        : [{ data: [] as { task_id: string; title: string; position: number }[] }, { data: [] as { task_id: string; user_id: string }[] }];
      const base = p.start_date ?? today;
      // Repeating tasks: only the latest of each series (as copying a project always did).
      const repeatedFrom = new Set((tasks ?? []).map((t) => t.repeated_from).filter(Boolean));
      const sections = (groups ?? []).slice(0, 30).map((g) => ({
        name: g.name,
        color: /^#[0-9a-fA-F]{6}$/.test(g.color ?? "") ? g.color : null,
        tasks: (tasks ?? [])
          .filter((t) => t.group_id === g.id && !repeatedFrom.has(t.id))
          .slice(0, 150)
          .map((t) => ({
            title: t.title,
            description: t.description ?? "",
            priority: t.priority,
            start: toRelDate(t.start_date, base),
            due: toRelDate(t.due_date, base),
            checklist: (steps ?? []).filter((s) => s.task_id === t.id).map((s) => s.title).slice(0, 50),
            assignee_id: (who ?? []).find((w) => w.task_id === t.id)?.user_id ?? null,
            assignee_role: null,
          })),
      }));
      return { ok: true, data: { name: `${p.name} (template)`.slice(0, 120), body: { description: p.description ?? "", color: /^#[0-9a-fA-F]{6}$/.test(p.color ?? "") ? p.color : null, length: p.start_date && p.end_date ? toRelDate(p.end_date, p.start_date) : null, sections } } };
    }
  }
}

export type TemplateLookups = {
  people: { id: string; name: string; role: string }[];
  categories: { id: string; name: string }[];
  rights: Awaited<ReturnType<typeof templateRights>>;
};

/** What the template editor can offer: colleagues, ticket categories, and what this person may save. */
export async function templateLookups(): Promise<TemplateLookups> {
  const me = await requireActiveProfile();
  const supabase = await createClient();
  const rights = await templateRights(me);
  const [{ data: people }, cats] = await Promise.all([
    supabase.from("profiles").select("*").eq("status", "active").order("first_name").then((r) => ({ ...r, data: keepStaff(r.data) })),
    rights.ticket.use ? supabase.from("as_categories").select("id, name, active").order("position") : Promise.resolve({ data: [] as { id: string; name: string; active: boolean }[] }),
  ]);
  return {
    people: (people ?? []).map((p) => ({ id: p.id, name: `${p.first_name} ${p.last_name}`.trim(), role: p.role })),
    categories: (cats.data ?? []).filter((c) => c.active !== false).map((c) => ({ id: c.id, name: c.name })),
    rights,
  };
}
