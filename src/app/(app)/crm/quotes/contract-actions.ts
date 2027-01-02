"use server";

import { revalidatePath } from "next/cache";
import { hasRole } from "@/lib/auth/roles";
import { requireActiveProfile } from "@/lib/auth/session";
import { canEditCrm } from "@/lib/crm";
import { getModuleLevel } from "@/lib/modules";
import { createClient } from "@/lib/supabase/server";
import { draftCloseSchema, milestoneSetSchema, variationSchema, winConvertSchema } from "@/lib/validation/quotes";

/**
 * Win, convert, milestones and variations (database update 0083). The database checks who may do each step
 * (the quote and opportunity editors; amounts and milestones need pricing.view; each record made under its own
 * rules) — these checks only give a clear message first. None of these refresh the page themselves: the
 * dialogs show their result and refresh when they close.
 */
type Result<T = undefined> = { ok: true; data?: T; message?: string } | { ok: false; error: string };

const friendly = (msg: string) => {
  if (/Could not find the function|schema cache/i.test(msg)) return "Run database update 0083 first.";
  if (/row-level security|permission denied/.test(msg)) return "You don't have access to do that.";
  return msg.replace(/^.*?ERROR:\s*/, "");
};
const fail = (e: { message: string } | string): { ok: false; error: string } => ({ ok: false, error: friendly(typeof e === "string" ? e : e.message) });
const firstIssue = (e: { issues: { message: string }[] }) => e.issues[0]?.message ?? "Please check the form";
const NO_CRM = "You don't have CRM access to change quotes — ask an administrator (Admin → Modules).";

async function crmEditor() {
  const me = await requireActiveProfile();
  const level = await getModuleLevel(me, "crm");
  return level && canEditCrm(level) ? me : null;
}

/** What the win dialog needs: projects to link (the ones this person can see) and who may make what. */
export async function winConvertPickers(quoteId: string): Promise<Result<{ projects: { id: string; name: string; code: string | null }[]; manager: boolean }>> {
  const me = await crmEditor();
  if (!me) return fail(NO_CRM);
  if (!/^[0-9a-f-]{36}$/i.test(quoteId)) return fail("That quote doesn't exist");
  const supabase = await createClient();
  const { data, error } = await supabase.from("projects").select("id, name, code").eq("is_template", false).in("status", ["active", "on_hold"]).order("name").limit(500);
  if (error) return fail(error);
  return { ok: true, data: { projects: (data ?? []) as { id: string; name: string; code: string | null }[], manager: hasRole(me.role, "manager") } };
}

export async function winConvert(input: unknown): Promise<Result<{ project_id: string | null; draft_id: string | null; made: string[] }>> {
  if (!(await crmEditor())) return fail(NO_CRM);
  const parsed = winConvertSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const v = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("quote_win_convert", {
    p_quote: v.quote_id,
    p_reason: v.reason,
    p_note: v.note ?? null,
    p_site: v.site ? { name: v.site.name, address: v.site.address ?? "" } : null,
    p_project: v.project ? { name: v.project.name, code: v.project.code ?? "", start_date: v.project.start_date ?? "" } : null,
    p_ticket: v.ticket,
    p_link_project: v.link_project ?? null,
    p_maintenance: v.maintenance ? { title: v.maintenance.title, every_months: v.maintenance.every_months ?? "", next_due: v.maintenance.next_due ?? "" } : null,
    p_materials: v.materials.length ? v.materials : null,
  });
  if (error) return fail(error);
  const r = data as unknown as { project_id: string | null; draft_id: string | null; maint_plan_id: string | null; made: Record<string, string> };
  // No revalidatePath here: it would refresh this page and close the result dialog. The pages are dynamic,
  // and the dialog refreshes this one when it's closed.
  const made = [...Object.keys(r.made ?? {}), ...(r.maint_plan_id ? ["maintenance plan"] : []), ...(r.draft_id ? ["draft material request"] : [])];
  return {
    ok: true,
    data: { project_id: r.project_id, draft_id: r.draft_id, made },
    message: `Won and converted${made.length ? ` — made ${made.join(", ")}` : ""}`,
  };
}

export async function setMilestone(input: unknown): Promise<Result> {
  if (!(await crmEditor())) return fail(NO_CRM);
  const parsed = milestoneSetSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const v = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc("quote_milestone_set", { p_milestone: v.id, p_status: v.status, p_invoice_ref: v.invoice_ref ?? null, p_note: v.note ?? null });
  if (error) return fail(error);
  return { ok: true, message: v.status === "invoiced" ? "Marked invoiced" : v.status === "ready" ? "Ready to invoice" : "Set back to not yet" };
}

export async function createVariation(input: unknown): Promise<Result<{ id: string }>> {
  if (!(await crmEditor())) return fail(NO_CRM);
  const parsed = variationSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("quote_variation_create", { p_quote: parsed.data.quote_id, p_title: parsed.data.title ?? null });
  if (error) return fail(error);
  revalidatePath("/crm/quotes");
  return { ok: true, data: { id: data as string } };
}

/** The draft from a quote was requested (the request just made) or discarded — anyone who may request materials on the project. */
export async function closeMaterialDraft(input: unknown): Promise<Result> {
  await requireActiveProfile();
  const parsed = draftCloseSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const supabase = await createClient();
  const { error } = await supabase.rpc("material_draft_close", { p_draft: parsed.data.id, p_request: parsed.data.request_id ?? null });
  if (error) return fail(error);
  return { ok: true, message: parsed.data.request_id ? "Draft used" : "Draft discarded" };
}
