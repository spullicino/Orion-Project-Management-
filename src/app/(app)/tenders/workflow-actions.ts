"use server";

import { revalidatePath } from "next/cache";
import { requireAccount, requireActiveProfile, requireRole } from "@/lib/auth/session";
import { maltaLocalToIso } from "@/lib/crm";
import { createClient } from "@/lib/supabase/server";
import { safeFileName } from "@/lib/tenders";
import {
  checklistItemSchema,
  clarificationSchema,
  messageFileSchema,
  messageSchema,
  outcomeSchema,
  submitSchema,
  templateSchema,
  tenderConvertSchema,
} from "@/lib/validation/tenders";
import type { Json } from "@/types/database";

/**
 * The rest of the tender workflow (database update 0079): messages, clarifications, the submission
 * checklist, sign-off and submission, the outcome and converting a won tender. The database decides who
 * may do what (row level security and its own checks); these give a clear message first. Messages and
 * their attachments are for anyone on the tender; the rest is for people allowed to change it.
 */
type Result<T = undefined> = { ok: true; data?: T; message?: string } | { ok: false; error: string };

const friendly = (msg: string) => {
  if (/does not exist|schema cache|Could not find the (table|function)/i.test(msg)) return "Run database update 0079 first.";
  if (/row-level security|permission denied/.test(msg)) return "You don't have access to do that.";
  if (/tender_clarifications_answered/.test(msg)) return "Write the answer first.";
  return msg.replace(/^.*?ERROR:\s*/, "");
};
const fail = (e: { message: string } | string): { ok: false; error: string } => ({ ok: false, error: friendly(typeof e === "string" ? e : e.message) });
const firstIssue = (e: { issues: { message: string }[] }) => e.issues[0]?.message ?? "Please check the form";
const toIso = (v: string | null | undefined) => (v ? maltaLocalToIso(v) : null);
const isId = (v: string) => /^[0-9a-f-]{36}$/i.test(v);

function refresh(id?: string | null) {
  revalidatePath("/tenders");
  if (id) revalidatePath(`/tenders/${id}`);
  revalidatePath("/work");
  revalidatePath("/attention");
  revalidatePath("/inbox");
}

// ------------------------------------------------------------------ Messages (anyone on the tender)
export async function postMessage(input: unknown): Promise<Result<{ id: string }>> {
  const me = await requireAccount();
  const parsed = messageSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("tender_messages")
    .insert({ ...parsed.data, author_id: me.id })
    .select("id")
    .single();
  if (error) return fail(error);
  refresh(parsed.data.tender_id);
  return { ok: true, data: { id: data.id } };
}

/** Where to upload an attachment to one's own message: <tender>/m/<message>/… (the database checks). */
export async function messageUploadTicket(tenderId: string, messageId: string, fileName: string): Promise<Result<{ path: string; token: string }>> {
  const me = await requireAccount();
  if (!isId(tenderId) || !isId(messageId)) return fail("Message not found");
  const supabase = await createClient();
  const { data: msg } = await supabase.from("tender_messages").select("id").eq("id", messageId).eq("tender_id", tenderId).eq("author_id", me.id).maybeSingle();
  if (!msg) return fail("You can only attach files to your own message.");
  const path = `${tenderId}/m/${messageId}/${Date.now().toString(36)}-${safeFileName(fileName)}`;
  const { data, error } = await supabase.storage.from("tenders").createSignedUploadUrl(path);
  if (error || !data) return fail(error?.message ?? "Couldn't start the upload");
  return { ok: true, data: { path: data.path, token: data.token } };
}

export async function registerMessageFile(input: unknown): Promise<Result> {
  const me = await requireAccount();
  const parsed = messageFileSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const v = parsed.data;
  if (!v.storage_path.startsWith(`${v.tender_id}/m/${v.message_id}/`)) return fail("That file isn't for this message");
  const supabase = await createClient();
  const { data: msg } = await supabase.from("tender_messages").select("visibility").eq("id", v.message_id).eq("author_id", me.id).maybeSingle();
  if (!msg) return fail("You can only attach files to your own message.");
  // The attachment takes the message's visibility (the database checks this too).
  const { error } = await supabase.from("tender_files").insert({ ...v, mime_type: v.mime_type ?? null, uploaded_by: me.id, visibility: msg.visibility });
  if (error) return fail(error);
  refresh(v.tender_id);
  return { ok: true };
}

export async function deleteMessage(tenderId: string, id: string): Promise<Result> {
  await requireAccount();
  const supabase = await createClient();
  const { data: files } = await supabase.from("tender_files").select("storage_path").eq("message_id", id);
  const { data, error } = await supabase.from("tender_messages").delete().eq("id", id).select("id");
  if (error) return fail(error);
  if (!data?.length) return fail("Only its author or an administrator can delete a message.");
  if (files?.length) await supabase.storage.from("tenders").remove(files.map((f) => f.storage_path));
  refresh(tenderId);
  return { ok: true, message: "Message deleted" };
}

/** Share a tender file with the JV / external people on it, or make it internal again (editors). */
export async function shareFile(tenderId: string, id: string, visibility: "internal" | "shared"): Promise<Result> {
  await requireAccount();
  const supabase = await createClient();
  const { error } = await supabase.rpc("tender_file_share", { p_file: id, p_visibility: visibility });
  if (error) return fail(error);
  refresh(tenderId);
  return { ok: true, message: visibility === "shared" ? "Shared with partners" : "Now internal" };
}

// ------------------------------------------------------------------ Clarifications (editors; the owner answers)
export async function saveClarification(input: unknown): Promise<Result> {
  await requireAccount();
  const parsed = clarificationSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const { id, tender_id, deadline, ...v } = parsed.data;
  const row = { ...v, answer: v.answer ?? null, owner_id: v.owner_id ?? null, deadline: toIso(deadline) };
  const supabase = await createClient();
  const { data, error } = id
    ? await supabase.from("tender_clarifications").update(row).eq("id", id).eq("tender_id", tender_id).select("id")
    : await supabase.from("tender_clarifications").insert({ ...row, tender_id }).select("id");
  if (error) return fail(error);
  if (!data?.length) return fail("You can't change this tender's clarifications.");
  refresh(tender_id);
  return { ok: true, message: "Saved" };
}

export async function deleteClarification(tenderId: string, id: string): Promise<Result> {
  await requireAccount();
  const supabase = await createClient();
  const { data, error } = await supabase.from("tender_clarifications").delete().eq("id", id).select("id");
  if (error) return fail(error);
  if (!data?.length) return fail("You can't change this tender's clarifications.");
  refresh(tenderId);
  return { ok: true, message: "Removed" };
}

// ------------------------------------------------------------------ Checklist, sign-off and submission
export async function applyChecklist(tenderId: string, templateId: string | null): Promise<Result> {
  await requireAccount();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("tender_checklist_apply", { p_tender: tenderId, p_template: templateId });
  if (error) return fail(error);
  refresh(tenderId);
  return { ok: true, message: data ? `${data} items added` : "Nothing new to add" };
}

export async function tickChecklist(tenderId: string, id: string, done: boolean, fileId: string | null = null): Promise<Result> {
  await requireAccount();
  const supabase = await createClient();
  const { error } = await supabase.rpc("tender_checklist_tick", { p_item: id, p_done: done, p_file: fileId });
  if (error) return fail(error);
  refresh(tenderId);
  return { ok: true };
}

export async function addChecklistItem(input: unknown): Promise<Result> {
  await requireAccount();
  const parsed = checklistItemSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const supabase = await createClient();
  const { data, error } = await supabase.from("tender_checklist_items").insert({ ...parsed.data, position: 100 }).select("id");
  if (error) return fail(error);
  if (!data?.length) return fail("You can't change this tender's checklist.");
  refresh(parsed.data.tender_id);
  return { ok: true, message: "Added" };
}

export async function deleteChecklistItem(tenderId: string, id: string): Promise<Result> {
  await requireAccount();
  const supabase = await createClient();
  const { data, error } = await supabase.from("tender_checklist_items").delete().eq("id", id).select("id");
  if (error) return fail(error);
  if (!data?.length) return fail("You can't change this tender's checklist.");
  refresh(tenderId);
  return { ok: true };
}

export async function signOff(tenderId: string, note: string | null, on = true): Promise<Result> {
  await requireAccount();
  if (note && note.length > 1000) return fail("Keep the note under 1,000 characters");
  const supabase = await createClient();
  const { error } = await supabase.rpc("tender_sign_off", { p_tender: tenderId, p_note: note?.trim() || null, p_on: on });
  if (error) return fail(error);
  refresh(tenderId);
  return { ok: true, message: on ? "Signed off" : "Sign-off undone" };
}

export async function submitTender(input: unknown): Promise<Result> {
  await requireAccount();
  const parsed = submitSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const v = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc("tender_submit", { p_tender: v.tender_id, p_reference: v.reference, p_at: toIso(v.at), p_note: v.note ?? null, p_file: v.file_id ?? null });
  if (error) return fail(error);
  refresh(v.tender_id);
  return { ok: true, message: "Submission recorded" };
}

// ------------------------------------------------------------------ Outcome and converting a won tender
export async function recordOutcome(input: unknown): Promise<Result> {
  await requireAccount();
  const parsed = outcomeSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const v = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc("tender_record_outcome", {
    p_tender: v.tender_id,
    p_outcome: v.outcome,
    p_reason: v.reason,
    p_note: v.note ?? null,
    p_competitor: v.competitor ?? null,
    p_winning_price: v.winning_price ?? null,
    p_lessons: v.lessons ?? null,
  });
  if (error) return fail(error);
  refresh(v.tender_id);
  revalidatePath("/crm");
  return { ok: true, message: "Outcome saved" };
}

export async function convertTender(input: unknown): Promise<Result<{ made: Record<string, string> }>> {
  await requireActiveProfile();
  const parsed = tenderConvertSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const v = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("tender_convert", {
    p_tender: v.tender_id,
    p_site: (v.site?.name ? v.site : null) as Json,
    p_project: (v.project?.name ? v.project : null) as Json,
    p_ticket: (v.ticket?.subject ? v.ticket : null) as Json,
    p_maintenance: (v.maintenance ?? null) as Json,
  });
  if (error) return fail(error);
  refresh(v.tender_id);
  revalidatePath("/crm");
  revalidatePath("/aftersales/maintenance");
  return { ok: true, data: { made: ((data as { made?: Record<string, string> } | null)?.made ?? {}) as Record<string, string> }, message: "Done — linked to the tender" };
}

// ------------------------------------------------------------------ Checklist templates (administrators)
export async function saveTemplate(input: unknown): Promise<Result<{ id: string }>> {
  await requireRole("admin");
  const parsed = templateSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const { id, name, category_id, items } = parsed.data;
  const supabase = await createClient();
  let templateId = id;
  if (id) {
    const { data, error } = await supabase.from("tender_checklist_templates").update({ name, category_id: category_id ?? null }).eq("id", id).select("id");
    if (error) return fail(error);
    if (!data?.length) return fail("That checklist doesn't exist.");
    const del = await supabase.from("tender_checklist_template_items").delete().eq("template_id", id);
    if (del.error) return fail(del.error);
  } else {
    const { data, error } = await supabase.from("tender_checklist_templates").insert({ name, category_id: category_id ?? null }).select("id").single();
    if (error) return fail(error);
    templateId = data.id;
  }
  const { error } = await supabase
    .from("tender_checklist_template_items")
    .insert(items.map((i, n) => ({ template_id: templateId!, position: n + 1, title: i.title, kind: i.kind, required: i.required, hint: i.hint ?? null })));
  if (error) return fail(error);
  revalidatePath("/tenders/checklists");
  return { ok: true, data: { id: templateId! }, message: "Checklist saved" };
}

export async function archiveTemplate(id: string, archived: boolean): Promise<Result> {
  await requireRole("admin");
  const supabase = await createClient();
  const { data, error } = await supabase.from("tender_checklist_templates").update({ archived_at: archived ? new Date().toISOString() : null }).eq("id", id).select("id");
  if (error) return fail(error);
  if (!data?.length) return fail("That checklist doesn't exist.");
  revalidatePath("/tenders/checklists");
  return { ok: true, message: archived ? "Archived" : "Back in use" };
}
