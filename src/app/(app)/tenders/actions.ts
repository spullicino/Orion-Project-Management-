"use server";

import { createHash, randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { requireAccount, requireActiveProfile, requireRole } from "@/lib/auth/session";
import { maltaLocalToIso } from "@/lib/crm";
import { createClient } from "@/lib/supabase/server";
import { safeFileName, type ImportResult } from "@/lib/tenders";
import {
  contactSchema,
  fileSchema,
  importSchema,
  noteSchema,
  personSchema,
  rejectSchema,
  routingSchema,
  statusSchema,
  taskSchema,
  tenderPricingSchema,
  tenderSchema,
  tokenSchema,
} from "@/lib/validation/tenders";
import type { Json } from "@/types/database";

/**
 * Tender Inbox (database update 0078). The database decides who sees and does what (row level security,
 * the access grants and its own checks); these only give a clear message first. Tender-only / external
 * people may use the ones marked "anyone on the tender" — everything else is Orion staff only.
 */
type Result<T = undefined> = { ok: true; data?: T; message?: string } | { ok: false; error: string };

const friendly = (msg: string) => {
  if (/does not exist|schema cache|Could not find the (table|function)/i.test(msg)) return "Run database update 0078 first.";
  if (/row-level security|permission denied/.test(msg)) return "You don't have access to do that.";
  if (/tenders_source_ref_key/.test(msg)) return "That tender is already in the inbox (same source and reference).";
  if (/tender_tasks_one_of_each/.test(msg)) return "That step is already on the list.";
  if (/tender_people_pkey/.test(msg)) return "They're already on this tender.";
  return msg.replace(/^.*?ERROR:\s*/, "");
};
const fail = (e: { message: string } | string): { ok: false; error: string } => ({ ok: false, error: friendly(typeof e === "string" ? e : e.message) });
const firstIssue = (e: { issues: { message: string }[] }) => e.issues[0]?.message ?? "Please check the form";
const toIso = (v: string | null | undefined) => (v ? maltaLocalToIso(v) : null);

function refresh(id?: string | null) {
  revalidatePath("/tenders");
  if (id) revalidatePath(`/tenders/${id}`);
  revalidatePath("/home");
  revalidatePath("/work");
  revalidatePath("/attention");
  revalidatePath("/inbox");
}

// ------------------------------------------------------------------ Add / change (staff)
export async function saveTender(input: unknown): Promise<Result<{ id: string }>> {
  const me = await requireActiveProfile();
  const parsed = tenderSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const { id, clarification_deadline, submission_deadline, ...v } = parsed.data;
  const row = {
    ...v,
    authority: v.authority ?? null,
    category_id: v.category_id ?? null,
    published_estimate: v.published_estimate ?? null,
    published_on: v.published_on ?? null,
    url: v.url ?? null,
    fit_score: v.fit_score ?? null,
    fit_reason: v.fit_reason ?? null,
    customer_id: v.customer_id ?? null,
    project_id: v.project_id ?? null,
    clarification_deadline: toIso(clarification_deadline),
    submission_deadline: toIso(submission_deadline),
  };
  const supabase = await createClient();
  if (id) {
    const { data, error } = await supabase.from("tenders").update(row).eq("id", id).select("id").maybeSingle();
    if (error) return fail(error);
    if (!data) return fail("You can't change this tender.");
    refresh(id);
    return { ok: true, data: { id }, message: "Saved" };
  }
  const { data, error } = await supabase.from("tenders").insert({ ...row, created_by: me.id }).select("id").single();
  if (error) return fail(/row-level security/.test(error.message) ? "You can't add tenders in that category — ask an administrator for access." : error);
  refresh(data.id);
  return { ok: true, data: { id: data.id }, message: "Tender added" };
}

export async function deleteTender(id: string): Promise<Result> {
  await requireActiveProfile();
  const supabase = await createClient();
  const { data, error } = await supabase.from("tenders").delete().eq("id", id).select("id");
  if (error) return fail(error);
  if (!data?.length) return fail("Only an administrator (or someone allowed to delete tenders) can delete it.");
  refresh();
  return { ok: true, message: "Tender deleted" };
}

// ------------------------------------------------------------------ Import (staff)
async function importRun(input: unknown, commit: boolean): Promise<Result<ImportResult[]>> {
  await requireActiveProfile();
  const parsed = importSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const { rows, source, via, file_name } = parsed.data;
  const supabase = await createClient();
  const res = commit
    ? await supabase.rpc("tender_import", { p_rows: rows as unknown as Json, p_source: source, p_via: via, p_file: file_name ?? null })
    : await supabase.rpc("tender_import_preview", { p_rows: rows as unknown as Json, p_source: source });
  if (res.error) return fail(res.error);
  if (commit) refresh();
  return { ok: true, data: (res.data ?? []) as unknown as ImportResult[] };
}
export async function previewImport(input: unknown) {
  return importRun(input, false);
}
export async function runImport(input: unknown) {
  return importRun(input, true);
}

// ------------------------------------------------------------------ Decisions
export async function acceptTender(id: string): Promise<Result<{ opportunityId: string }>> {
  await requireActiveProfile();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("tender_accept", { p_tender: id });
  if (error) return fail(error);
  refresh(id);
  revalidatePath("/crm");
  return { ok: true, data: { opportunityId: String(data) }, message: "Accepted — the opportunity and its six tasks are ready" };
}

export async function rejectTender(input: unknown): Promise<Result> {
  await requireActiveProfile();
  const parsed = rejectSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const supabase = await createClient();
  const { error } = await supabase.rpc("tender_reject", { p_tender: parsed.data.id, p_reason: parsed.data.reason, p_note: parsed.data.note ?? null });
  if (error) return fail(error);
  refresh(parsed.data.id);
  return { ok: true, message: "Rejected" };
}

/** Anyone who sees the tender: follow (or stop following) its updates. */
export async function watchTender(id: string, on: boolean): Promise<Result> {
  await requireAccount();
  const supabase = await createClient();
  const { error } = await supabase.rpc("tender_watch", { p_tender: id, p_on: on });
  if (error) return fail(error);
  refresh(id);
  return { ok: true, message: on ? "Watching — you'll hear about changes" : "Stopped watching" };
}

export async function setTenderStatus(input: unknown): Promise<Result> {
  await requireActiveProfile();
  const parsed = statusSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const supabase = await createClient();
  const { error } = await supabase.rpc("tender_set_status", { p_tender: parsed.data.id, p_status: parsed.data.status, p_reason: parsed.data.reason ?? null, p_note: parsed.data.note ?? null });
  if (error) return fail(error);
  refresh(parsed.data.id);
  revalidatePath("/crm");
  return { ok: true, message: "Saved" };
}

// ------------------------------------------------------------------ Routing and people (staff)
export async function saveRouting(input: unknown): Promise<Result> {
  await requireActiveProfile();
  const parsed = routingSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const { id, ...v } = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("tenders")
    .update({ owner_id: v.owner_id ?? null, backup_id: v.backup_id ?? null, approver_id: v.approver_id ?? null, team_id: v.team_id ?? null })
    .eq("id", id)
    .select("id")
    .maybeSingle();
  if (error) return fail(error);
  if (!data) return fail("You can't change who this tender is routed to.");
  refresh(id);
  return { ok: true, message: "Saved" };
}

export async function addTenderPerson(input: unknown): Promise<Result> {
  const me = await requireActiveProfile();
  const parsed = personSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const supabase = await createClient();
  const { error } = await supabase.from("tender_people").insert({ ...parsed.data, added_by: me.id });
  if (error) return fail(/row-level security/.test(error.message) ? "You can only add people whose access already covers this tender (Admin → Access rights)." : error);
  refresh(parsed.data.tender_id);
  return { ok: true, message: "Added — they've been told" };
}

export async function removeTenderPerson(tenderId: string, userId: string): Promise<Result> {
  await requireActiveProfile();
  const supabase = await createClient();
  const { data, error } = await supabase.from("tender_people").delete().eq("tender_id", tenderId).eq("user_id", userId).select("user_id");
  if (error) return fail(error);
  if (!data?.length) return fail("You can't change who's on this tender.");
  refresh(tenderId);
  return { ok: true, message: "Removed" };
}

// ------------------------------------------------------------------ Contacts, notes, tasks (anyone on the tender, as allowed)
export async function saveContact(input: unknown): Promise<Result> {
  const me = await requireAccount();
  const parsed = contactSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const supabase = await createClient();
  const { error } = await supabase.from("tender_contacts").insert({ ...parsed.data, created_by: me.id });
  if (error) return fail(error);
  refresh(parsed.data.tender_id);
  return { ok: true, message: "Contact added" };
}

export async function deleteContact(tenderId: string, id: string): Promise<Result> {
  await requireAccount();
  const supabase = await createClient();
  const { data, error } = await supabase.from("tender_contacts").delete().eq("id", id).select("id");
  if (error) return fail(error);
  if (!data?.length) return fail("You can't change this tender's contacts.");
  refresh(tenderId);
  return { ok: true };
}

export async function addNote(input: unknown): Promise<Result> {
  const me = await requireAccount();
  const parsed = noteSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const supabase = await createClient();
  const { error } = await supabase.from("tender_notes").insert({ ...parsed.data, author_id: me.id });
  if (error) return fail(error);
  refresh(parsed.data.tender_id);
  return { ok: true, message: "Note added" };
}

export async function deleteNote(tenderId: string, id: string): Promise<Result> {
  await requireAccount();
  const supabase = await createClient();
  const { data, error } = await supabase.from("tender_notes").delete().eq("id", id).select("id");
  if (error) return fail(error);
  if (!data?.length) return fail("Only its author or an administrator can delete it.");
  refresh(tenderId);
  return { ok: true };
}

export async function saveTask(input: unknown): Promise<Result> {
  const me = await requireAccount();
  const parsed = taskSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const { id, tender_id, title, due_at, assignee_id } = parsed.data;
  const supabase = await createClient();
  const row = { title, due_at: toIso(due_at), assignee_id: assignee_id ?? null };
  const { data, error } = id
    ? await supabase.from("tender_tasks").update(row).eq("id", id).select("id")
    : await supabase.from("tender_tasks").insert({ ...row, tender_id, kind: "other", position: 99, created_by: me.id }).select("id");
  if (error) return fail(error);
  if (!data?.length) return fail("You can't change this tender's tasks.");
  refresh(tender_id);
  return { ok: true, message: "Saved" };
}

export async function toggleTask(tenderId: string, id: string, done: boolean): Promise<Result> {
  await requireAccount();
  const supabase = await createClient();
  const { error } = await supabase.rpc("tender_task_done", { p_task: id, p_done: done });
  if (error) return fail(error);
  refresh(tenderId);
  return { ok: true };
}

// ------------------------------------------------------------------ Pricing (pricing grants only)
export async function saveTenderPricing(input: unknown): Promise<Result> {
  await requireAccount();
  const parsed = tenderPricingSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const { tender_id, bid_price, cost, note } = parsed.data;
  const supabase = await createClient();
  const { data: existing } = await supabase.from("tender_pricing").select("tender_id").eq("tender_id", tender_id).maybeSingle();
  const row = { bid_price, cost, note: note ?? null };
  const { data, error } = existing
    ? await supabase.from("tender_pricing").update(row).eq("tender_id", tender_id).select("tender_id")
    : await supabase.from("tender_pricing").insert({ tender_id, ...row }).select("tender_id");
  if (error) return fail(/row-level security/.test(error.message) ? "You need a pricing grant to change the bid price." : error);
  if (!data?.length) return fail("You need a pricing grant to change the bid price.");
  refresh(tender_id);
  return { ok: true, message: "Pricing saved" };
}

// ------------------------------------------------------------------ Files (anyone who may change the tender)
/** Where to upload a file (the browser uploads it straight to the private bucket; the database checks who may). */
export async function fileUploadTicket(tenderId: string, fileName: string): Promise<Result<{ path: string; token: string }>> {
  await requireAccount();
  if (!/^[0-9a-f-]{36}$/i.test(tenderId)) return fail("Tender not found");
  const supabase = await createClient();
  const { data: rights } = await supabase.rpc("tender_rights", { p_ids: [tenderId] });
  if (!rights?.[0]?.edit) return fail("You can't add files to this tender.");
  const path = `${tenderId}/${Date.now().toString(36)}-${safeFileName(fileName)}`;
  const { data, error } = await supabase.storage.from("tenders").createSignedUploadUrl(path);
  if (error || !data) return fail(error?.message ?? "Couldn't start the upload");
  return { ok: true, data: { path: data.path, token: data.token } };
}

export async function registerFile(input: unknown): Promise<Result> {
  const me = await requireAccount();
  const parsed = fileSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  if (!parsed.data.storage_path.startsWith(`${parsed.data.tender_id}/`)) return fail("That file isn't for this tender");
  const supabase = await createClient();
  const { error } = await supabase.from("tender_files").insert({ ...parsed.data, mime_type: parsed.data.mime_type ?? null, uploaded_by: me.id });
  if (error) return fail(error);
  refresh(parsed.data.tender_id);
  return { ok: true, message: "File added" };
}

export async function deleteFile(tenderId: string, id: string): Promise<Result> {
  await requireAccount();
  const supabase = await createClient();
  const { data, error } = await supabase.from("tender_files").delete().eq("id", id).select("storage_path");
  if (error) return fail(error);
  if (!data?.length) return fail("You can't remove this tender's files.");
  await supabase.storage.from("tenders").remove(data.map((f) => f.storage_path));
  refresh(tenderId);
  return { ok: true, message: "File removed" };
}

// ------------------------------------------------------------------ Feed tokens (administrators)
/** A new write-only feed token. It's shown once: only its SHA-256 is kept. */
export async function createImportToken(input: unknown): Promise<Result<{ token: string }>> {
  const me = await requireRole("admin");
  const parsed = tokenSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const token = `ortk_${randomBytes(24).toString("base64url")}`;
  const hash = createHash("sha256").update(token).digest("hex");
  const supabase = await createClient();
  const { error } = await supabase.from("tender_import_tokens").insert({ name: parsed.data.name, source: parsed.data.source, token_hash: hash, created_by: me.id });
  if (error) return fail(error);
  revalidatePath("/tenders/import");
  return { ok: true, data: { token }, message: "Token made — copy it now, it won't be shown again" };
}

export async function revokeImportToken(id: string): Promise<Result> {
  const me = await requireRole("admin");
  const supabase = await createClient();
  const { data, error } = await supabase.from("tender_import_tokens").update({ revoked_at: new Date().toISOString(), revoked_by: me.id }).eq("id", id).is("revoked_at", null).select("id");
  if (error) return fail(error);
  if (!data?.length) return fail("Already revoked");
  revalidatePath("/tenders/import");
  return { ok: true, message: "Token revoked — the feed can't import any more" };
}

