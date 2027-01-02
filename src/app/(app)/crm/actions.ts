"use server";

import { revalidatePath } from "next/cache";
import { requireActiveProfile } from "@/lib/auth/session";
import { canEditCrm, isCrmManager, maltaLocalToIso } from "@/lib/crm";
import { getModuleLevel, type ModuleLevel } from "@/lib/modules";
import { createClient } from "@/lib/supabase/server";
import {
  accountSchema,
  activityEditSchema,
  bulkAccountSchema,
  activitySchema,
  categorySchema,
  contactCrmSchema,
  followUpDoneSchema,
  mergeSchema,
  notDuplicateSchema,
  siteContactRemoveSchema,
  siteContactSchema,
  unmergeSchema,
} from "@/lib/validation/crm";

/**
 * CRM (database update 0076). The database decides who may do what (app.crm_level(), RLS and the merge
 * functions); these checks only give a clear message first.
 */
type Result<T = undefined> = { ok: true; data?: T; message?: string } | { ok: false; error: string };

const friendly = (msg: string) => {
  if (/does not exist|schema cache|Could not find the (table|function)/i.test(msg)) return "Run database update 0076 first.";
  if (/row-level security|permission denied/.test(msg)) return "You don't have access to do that.";
  if (/as_contacts_one_primary/.test(msg)) return "This client already has a primary contact — untick that one first.";
  return msg.replace(/^.*?ERROR:\s*/, "");
};
const fail = (e: { message: string } | string): { ok: false; error: string } => ({ ok: false, error: friendly(typeof e === "string" ? e : e.message) });
const firstIssue = (e: { issues: { message: string }[] }) => e.issues[0]?.message ?? "Please check the form";

/** Signed in, staff, and at least this CRM level. */
async function crm(minimum: "viewer" | "agent" | "manager" = "agent"): Promise<{ id: string; level: ModuleLevel } | null> {
  const me = await requireActiveProfile();
  const level = await getModuleLevel(me, "crm");
  if (!level) return null;
  if (minimum === "agent" && !canEditCrm(level)) return null;
  if (minimum === "manager" && !isCrmManager(level)) return null;
  return { id: me.id, level };
}
const NO_CRM = "You don't have CRM access — ask an administrator (Admin → Modules).";

function refresh(customerId?: string | null) {
  if (customerId) revalidatePath(`/clients/${customerId}`);
  revalidatePath("/clients");
  revalidatePath("/crm", "layout");
  revalidatePath("/home");
  revalidatePath("/work");
  revalidatePath("/attention");
}

// ------------------------------------------------------------------ Account and contacts
export async function saveAccount(input: unknown): Promise<Result> {
  if (!(await crm())) return fail(NO_CRM);
  const parsed = accountSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const { id, ...patch } = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase.from("as_customers").update(patch).eq("id", id).select("id");
  if (error) return fail(error);
  if (!data?.length) return fail("That client doesn't exist, or you can't change it.");
  refresh(id);
  return { ok: true, message: "Saved" };
}

/** Data quality (24E), CRM managers: set the owner or the account type of the chosen clients. */
export async function bulkSetAccount(input: unknown): Promise<Result<{ changed: number }>> {
  if (!(await crm("manager"))) return fail("Only CRM managers can change clients in bulk.");
  const parsed = bulkAccountSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const { field, ids, value } = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase.from("as_customers").update(field === "owner_id" ? { owner_id: value } : { account_type: value }).in("id", ids).is("merged_into_id", null).select("id");
  if (error) return fail(error);
  refresh();
  revalidatePath("/crm/data-quality");
  const n = data?.length ?? 0;
  if (!n) return fail("None of those clients could be changed.");
  return { ok: true, data: { changed: n }, message: `${n} ${n === 1 ? "client" : "clients"} updated` };
}

export async function saveContactCrm(input: unknown): Promise<Result> {
  if (!(await crm())) return fail(NO_CRM);
  const parsed = contactCrmSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const { id, ...patch } = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase.from("as_contacts").update(patch).eq("id", id).select("customer_id");
  if (error) return fail(error);
  if (!data?.length) return fail("That contact doesn't exist, or you can't change it.");
  refresh(data[0].customer_id);
  return { ok: true, message: "Saved" };
}

export async function addSiteContact(input: unknown): Promise<Result> {
  if (!(await crm())) return fail(NO_CRM);
  const parsed = siteContactSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const supabase = await createClient();
  const me = (await supabase.auth.getUser()).data.user?.id;
  const { error } = await supabase.from("as_site_contacts").upsert({ ...parsed.data, created_by: me }, { onConflict: "site_id,contact_id" });
  if (error) return fail(error);
  refresh();
  return { ok: true, message: "Site contact added" };
}

export async function removeSiteContact(input: unknown): Promise<Result> {
  if (!(await crm())) return fail(NO_CRM);
  const parsed = siteContactRemoveSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const supabase = await createClient();
  const { error } = await supabase.from("as_site_contacts").delete().eq("site_id", parsed.data.site_id).eq("contact_id", parsed.data.contact_id);
  if (error) return fail(error);
  refresh();
  return { ok: true };
}

// ------------------------------------------------------------------ Notes, calls, follow-ups
export async function addActivity(input: unknown): Promise<Result<{ id: string }>> {
  const me = await crm();
  if (!me) return fail(NO_CRM);
  const parsed = activitySchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const v = parsed.data;
  const follow = v.kind === "follow_up";
  const due = follow ? maltaLocalToIso(v.due_at) : null;
  if (follow && !due) return fail("Choose when it's due");
  const occurred = !follow && v.occurred_at ? maltaLocalToIso(v.occurred_at) : null;
  if (occurred && Date.parse(occurred) > Date.now() + 5 * 60000) return fail("That's in the future — use a follow-up for what's still to do.");
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("crm_activities")
    .insert({
      kind: v.kind,
      customer_id: v.customer_id,
      subject: v.subject,
      body: v.body ?? null,
      contact_id: v.contact_id ?? null,
      site_id: v.site_id ?? null,
      ...(occurred ? { occurred_at: occurred } : {}),
      due_at: due,
      assigned_to: follow ? (v.assigned_to ?? me.id) : null,
      created_by: me.id,
    })
    .select("id")
    .single();
  if (error || !data) return fail(error ?? "Couldn't save");
  refresh(v.customer_id);
  return { ok: true, data: { id: data.id }, message: follow ? "Follow-up added" : "Added to the timeline" };
}

export async function updateActivity(input: unknown): Promise<Result> {
  if (!(await crm())) return fail(NO_CRM);
  const parsed = activityEditSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const { id, due_at, assigned_to, ...rest } = parsed.data;
  const patch: { subject: string; body: string | null; due_at?: string; assigned_to?: string } = { subject: rest.subject, body: rest.body ?? null };
  if (due_at !== undefined) {
    const due = maltaLocalToIso(due_at);
    if (!due) return fail("Choose when it's due");
    patch.due_at = due;
  }
  if (assigned_to !== undefined && assigned_to !== null) patch.assigned_to = assigned_to;
  const supabase = await createClient();
  const { data, error } = await supabase.from("crm_activities").update(patch).eq("id", id).select("customer_id");
  if (error) return fail(error);
  if (!data?.length) return fail("Only whoever wrote it, the person it's for, or a CRM manager can change it.");
  refresh(data[0].customer_id);
  return { ok: true, message: "Saved" };
}

export async function setFollowUpDone(input: unknown): Promise<Result> {
  if (!(await crm())) return fail(NO_CRM);
  const parsed = followUpDoneSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("crm_activities")
    .update({ done_at: parsed.data.done ? new Date().toISOString() : null })
    .eq("id", parsed.data.id)
    .eq("kind", "follow_up")
    .select("customer_id");
  if (error) return fail(error);
  if (!data?.length) return fail("Only whoever wrote it, the person it's for, or a CRM manager can tick it off.");
  refresh(data[0].customer_id);
  return { ok: true, message: parsed.data.done ? "Done" : "Opened again" };
}

export async function deleteActivity(id: string): Promise<Result> {
  if (!(await crm())) return fail(NO_CRM);
  const supabase = await createClient();
  const { data, error } = await supabase.from("crm_activities").delete().eq("id", id).select("customer_id");
  if (error) return fail(error);
  if (!data?.length) return fail("Only whoever wrote it or a CRM manager can delete it.");
  refresh(data[0].customer_id);
  return { ok: true, message: "Deleted (kept in the audit log)" };
}

// ------------------------------------------------------------------ Duplicates and merging (CRM managers)
export async function mergeClients(input: unknown): Promise<Result<{ mergeId: string }>> {
  if (!(await crm("manager"))) return fail("Only CRM managers and administrators can merge clients.");
  const parsed = mergeSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("crm_merge_customers", { p_keep: parsed.data.keep, p_merge: parsed.data.merge, p_reason: parsed.data.reason });
  if (error) return fail(error);
  refresh(parsed.data.keep);
  return { ok: true, data: { mergeId: data as string }, message: "Merged — you can undo it in Data quality → Merges" };
}

export async function unmergeClients(input: unknown): Promise<Result> {
  if (!(await crm("manager"))) return fail("Only CRM managers and administrators can undo a merge.");
  const parsed = unmergeSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const supabase = await createClient();
  const { error } = await supabase.rpc("crm_unmerge_customers", { p_merge: parsed.data.mergeId, p_reason: parsed.data.reason });
  if (error) return fail(error);
  refresh();
  return { ok: true, message: "Merge undone — both clients are back" };
}

export async function markNotDuplicate(input: unknown): Promise<Result> {
  if (!(await crm("manager"))) return fail("Only CRM managers and administrators can do that.");
  const parsed = notDuplicateSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const [a, b] = [parsed.data.a, parsed.data.b].sort();
  const supabase = await createClient();
  const { error } = await supabase.from("crm_not_duplicates").upsert({ a, b }, { onConflict: "a,b" });
  if (error) return fail(error);
  refresh();
  return { ok: true, message: "They won't be suggested again" };
}

// ------------------------------------------------------------------ Categories (administrators)
export async function saveCrmCategory(input: unknown): Promise<Result> {
  const me = await crm("viewer");
  if (!me || me.level !== "manager") return fail("Only administrators change categories.");
  const parsed = categorySchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const { id, archived, ...patch } = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("crm_categories")
    .update({ ...patch, archived_at: archived ? new Date().toISOString() : null })
    .eq("id", id)
    .select("id");
  if (error) return fail(/crm_categories_name/.test(error.message) ? "Another category already has that name." : error);
  if (!data?.length) return fail("Only administrators change categories.");
  revalidatePath("/crm/categories");
  return { ok: true, message: "Saved" };
}
