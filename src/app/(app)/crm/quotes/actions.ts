"use server";

import { revalidatePath } from "next/cache";
import { requireActiveProfile } from "@/lib/auth/session";
import { canEditCrm } from "@/lib/crm";
import { getModuleLevel } from "@/lib/modules";
import { createClient } from "@/lib/supabase/server";
import { createQuoteForClientSchema, createQuoteSchema, newRevisionSchema, quoteStatusSchema, saveQuoteSchema } from "@/lib/validation/quotes";

/**
 * Quotes (database update 0080). Every change goes through a database function that checks who may do
 * it — visibility follows the opportunity, prices need pricing grants and costs cost.view; these checks
 * only give a clear message first.
 */
type Result<T = undefined> = { ok: true; data?: T } | { ok: false; error: string; conflict?: boolean };

const friendly = (msg: string) => {
  if (/does not exist|schema cache|Could not find the (table|function)/i.test(msg)) return "Run database update 0080 first.";
  if (/row-level security|permission denied/.test(msg)) return "You don't have access to do that.";
  return msg.replace(/^.*?ERROR:\s*/, "");
};
const fail = (e: { message: string; code?: string } | string): { ok: false; error: string; conflict?: boolean } =>
  typeof e === "string" ? { ok: false, error: friendly(e) } : { ok: false, error: friendly(e.message), conflict: e.code === "PT409" || /Someone else changed this quote/.test(e.message) || undefined };
const firstIssue = (e: { issues: { message: string }[] }) => e.issues[0]?.message ?? "Please check the quote";
const NO_CRM = "You don't have CRM access to change quotes — ask an administrator (Admin → Modules).";

/** Signed in, staff, and a CRM agent or manager. */
async function crmEditor(): Promise<boolean> {
  const me = await requireActiveProfile();
  const level = await getModuleLevel(me, "crm");
  return !!level && canEditCrm(level);
}

function refresh(id?: string | null) {
  revalidatePath("/crm/quotes");
  if (id) revalidatePath(`/crm/quotes/${id}`);
}

export async function createQuote(input: unknown): Promise<Result<{ id: string }>> {
  if (!(await crmEditor())) return fail(NO_CRM);
  const parsed = createQuoteSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const v = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("quote_create", {
    p_opportunity: v.opportunity_id,
    p_title: v.title || null,
    p_tender: v.tender_id ?? null,
    p_ticket: v.ticket_id ?? null,
  });
  if (error) return fail(error);
  refresh();
  revalidatePath(`/crm/opportunities/${v.opportunity_id}`);
  return { ok: true, data: { id: data as string } };
}

export async function createQuoteForClient(input: unknown): Promise<Result<{ id: string }>> {
  if (!(await crmEditor())) return fail(NO_CRM);
  const parsed = createQuoteForClientSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const v = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("quote_create_for_client", {
    p_customer: v.customer_id,
    p_title: v.title,
    p_site: v.site_id ?? null,
    p_contact: v.contact_id ?? null,
    p_category: v.category_id ?? null,
    p_ticket: v.ticket_id ?? null,
  });
  if (error) return fail(error);
  refresh();
  revalidatePath("/crm");
  revalidatePath(`/clients/${v.customer_id}`);
  return { ok: true, data: { id: data as string } };
}

/** One autosave of the builder. Returns the new version; a conflict (someone else saved first) says so. */
export async function saveQuote(input: unknown): Promise<Result<{ version: number }>> {
  if (!(await crmEditor())) return fail(NO_CRM);
  const parsed = saveQuoteSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const v = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("quote_save", { p_revision: v.revision_id, p_version: v.version, p_doc: v.doc });
  if (error) return fail(error);
  // No revalidatePath: in a server action it refreshes the page being viewed (Next docs), which remounted the
  // builder after every autosave (tab and cursor lost). The Quotes list is a dynamic page: fresh when opened.
  return { ok: true, data: { version: data as number } };
}

export async function newRevision(input: unknown): Promise<Result<{ revision_id: string }>> {
  if (!(await crmEditor())) return fail(NO_CRM);
  const parsed = newRevisionSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("quote_new_revision", { p_quote: parsed.data.quote_id, p_note: parsed.data.note || null });
  if (error) return fail(error);
  refresh(parsed.data.quote_id);
  return { ok: true, data: { revision_id: data as string } };
}

export async function setQuoteStatus(input: unknown): Promise<Result> {
  if (!(await crmEditor())) return fail(NO_CRM);
  const parsed = quoteStatusSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const supabase = await createClient();
  const { error } = await supabase.rpc("quote_set_status", { p_quote: parsed.data.quote_id, p_status: parsed.data.status, p_note: parsed.data.note || null });
  if (error) return fail(error);
  refresh(parsed.data.quote_id);
  return { ok: true };
}
