"use server";

import { defaultProbability } from "@/lib/opportunities";

import { revalidatePath } from "next/cache";
import { requireActiveProfile } from "@/lib/auth/session";
import { canEditCrm } from "@/lib/crm";
import { loadClientPickers } from "@/lib/data/opportunities";
import { getModuleLevel } from "@/lib/modules";
import { maltaLocalToIso } from "@/lib/opportunities";
import { createClient } from "@/lib/supabase/server";
import { approvalSchema, convertSchema, moveStageSchema, nextActionSchema, opportunitySchema, pricingSchema } from "@/lib/validation/opportunities";

/**
 * Opportunities (database update 0077). Row level security and the database's rules decide who sees and
 * changes what, and pricing is its own table readable only with a pricing grant; these checks only give a
 * clear message first.
 */
type Result<T = undefined> = { ok: true; data?: T; message?: string } | { ok: false; error: string };

const friendly = (msg: string) => {
  if (/does not exist|schema cache|Could not find the (table|function)/i.test(msg)) return "Run database update 0077 first.";
  if (/row-level security|permission denied/.test(msg)) return "You don't have access to do that.";
  if (/crm_opportunities_who/.test(msg)) return "Choose the client, or write the prospect's name.";
  if (/crm_opportunities_outcome/.test(msg)) return "Choose why it was won or lost.";
  if (/crm_opportunities_next/.test(msg)) return "Write what the next action is.";
  if (/crm_opportunities_one_(project|ticket)/.test(msg)) return "That project or ticket already belongs to another opportunity.";
  return msg.replace(/^.*?ERROR:\s*/, "");
};
const fail = (e: { message: string } | string): { ok: false; error: string } => ({ ok: false, error: friendly(typeof e === "string" ? e : e.message) });
const firstIssue = (e: { issues: { message: string }[] }) => e.issues[0]?.message ?? "Please check the form";
const NO_CRM = "You don't have CRM access — ask an administrator (Admin → Modules).";

/** Signed in, staff, and a CRM agent or manager. */
async function crmEditor(): Promise<{ id: string } | null> {
  const me = await requireActiveProfile();
  const level = await getModuleLevel(me, "crm");
  return level && canEditCrm(level) ? { id: me.id } : null;
}

function refresh(id?: string | null, customerId?: string | null) {
  revalidatePath("/crm");
  if (id) revalidatePath(`/crm/opportunities/${id}`);
  if (customerId) revalidatePath(`/clients/${customerId}`);
  revalidatePath("/home");
  revalidatePath("/work");
  revalidatePath("/attention");
  revalidatePath("/inbox");
}

const toIso = (v: string | null | undefined) => (v ? (maltaLocalToIso(v) ?? v) : null);

// ------------------------------------------------------------------ Create / change
export async function saveOpportunity(input: unknown): Promise<Result<{ id: string }>> {
  const me = await crmEditor();
  if (!me) return fail(NO_CRM);
  const parsed = opportunitySchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const { id, published_estimate, next_action_at, stage, ...v } = parsed.data;
  const when = toIso(next_action_at);
  if (next_action_at && !when) return fail("Choose when the next action is");
  const row = {
    ...v,
    published_estimate: published_estimate ?? null,
    next_action_at: v.next_action ? when : null,
    // Without a client there's no site or contact.
    site_id: v.customer_id ? v.site_id : null,
    contact_id: v.customer_id ? v.contact_id : null,
  };
  const supabase = await createClient();
  if (id) {
    const { data, error } = await supabase.from("crm_opportunities").update(row).eq("id", id).select("id, customer_id").maybeSingle();
    if (error) return fail(error);
    if (!data) return fail("You can't change this opportunity.");
    refresh(id, data.customer_id);
    return { ok: true, data: { id }, message: "Saved" };
  }
  const { data, error } = await supabase
    .from("crm_opportunities")
    .insert({ ...row, ...(stage ? { stage, probability: row.probability ?? defaultProbability(stage) } : {}), owner_id: row.owner_id ?? me.id, created_by: me.id })
    .select("id, customer_id")
    .single();
  if (error) return fail(error);
  refresh(data.id, data.customer_id);
  return { ok: true, data: { id: data.id }, message: "Opportunity added" };
}

export async function moveStage(input: unknown): Promise<Result> {
  if (!(await crmEditor())) return fail(NO_CRM);
  const parsed = moveStageSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const { id, stage, reason, note } = parsed.data;
  const closing = stage === "won" || stage === "lost";
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("crm_opportunities")
    .update({ stage, outcome_reason: closing ? reason : null, outcome_note: closing ? (note ?? null) : null })
    .eq("id", id)
    .select("id, customer_id")
    .maybeSingle();
  if (error) return fail(error);
  if (!data) return fail("You can't change this opportunity.");
  refresh(id, data.customer_id);
  return { ok: true, message: stage === "won" ? "Marked won" : stage === "lost" ? "Marked lost" : "Moved" };
}

export async function setNextAction(input: unknown): Promise<Result> {
  if (!(await crmEditor())) return fail(NO_CRM);
  const parsed = nextActionSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const { id, next_action, next_action_at } = parsed.data;
  const when = toIso(next_action_at);
  if (next_action && next_action_at && !when) return fail("Choose when the next action is");
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("crm_opportunities")
    .update({ next_action: next_action ?? null, next_action_at: next_action ? when : null })
    .eq("id", id)
    .select("id, customer_id")
    .maybeSingle();
  if (error) return fail(error);
  if (!data) return fail("You can't change this opportunity.");
  refresh(id, data.customer_id);
  return { ok: true, message: next_action ? "Next action saved" : "Next action done" };
}

export async function deleteOpportunity(id: string): Promise<Result> {
  const me = await requireActiveProfile();
  if (me.role !== "admin") return fail("Only administrators can delete an opportunity — mark it lost instead.");
  const supabase = await createClient();
  const { data, error } = await supabase.from("crm_opportunities").delete().eq("id", id).select("id, customer_id").maybeSingle();
  if (error) return fail(error);
  if (!data) return fail("It's already gone.");
  refresh(null, data.customer_id);
  return { ok: true, message: "Deleted" };
}

// ------------------------------------------------------------------ Pricing (pricing grants only)
export async function savePricing(input: unknown): Promise<Result> {
  if (!(await crmEditor())) return fail(NO_CRM);
  const parsed = pricingSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const { opportunity_id, value, cost, discount_pct, ask_approval } = parsed.data;
  const supabase = await createClient();
  const { data: before } = await supabase.from("crm_opportunity_pricing").select("approval, discount_pct").eq("opportunity_id", opportunity_id).maybeSingle();
  const row: { value: number | null; cost: number | null; discount_pct: number; approval?: "requested" | "not_needed" } = { value, cost, discount_pct };
  if (discount_pct === 0) row.approval = "not_needed";
  else if (ask_approval && (!before || before.approval === "not_needed" || before.approval === "rejected" || Number(before.discount_pct) !== discount_pct)) row.approval = "requested";
  const q = before
    ? supabase.from("crm_opportunity_pricing").update(row).eq("opportunity_id", opportunity_id).select("opportunity_id").maybeSingle()
    : supabase.from("crm_opportunity_pricing").insert({ opportunity_id, ...row }).select("opportunity_id").maybeSingle();
  const { data, error } = await q;
  if (error) return fail(error);
  if (!data) return fail("You can't change the pricing of this opportunity.");
  refresh(opportunity_id);
  return { ok: true, message: row.approval === "requested" ? "Saved — discount sent for approval" : "Pricing saved" };
}

export async function decideDiscount(input: unknown): Promise<Result> {
  if (!(await crmEditor())) return fail(NO_CRM);
  const parsed = approvalSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const { opportunity_id, approve, note } = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("crm_opportunity_pricing")
    .update({ approval: approve ? "approved" : "rejected", approval_note: note ?? null })
    .eq("opportunity_id", opportunity_id)
    .eq("approval", "requested")
    .select("opportunity_id")
    .maybeSingle();
  if (error) return fail(error);
  if (!data) return fail("It's no longer waiting for approval.");
  refresh(opportunity_id);
  return { ok: true, message: approve ? "Discount approved" : "Discount rejected" };
}

// ------------------------------------------------------------------ Convert (once)
export async function convertOpportunity(input: unknown): Promise<Result<{ project_id: string | null; ticket_id: string | null; customer_id: string }>> {
  if (!(await crmEditor())) return fail(NO_CRM);
  const parsed = convertSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const { id, site, project, ticket } = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("crm_convert_opportunity", {
    p_opp: id,
    p_site: site,
    p_project: project ? { ...project, start_date: project.start_date ?? null } : null,
    p_ticket: ticket,
  });
  if (error) return fail(error);
  refresh(id, data.customer_id);
  revalidatePath("/clients");
  if (data.project_id) revalidatePath("/projects");
  const made = Object.keys(data.made ?? {});
  return {
    ok: true,
    data: { project_id: data.project_id, ticket_id: data.ticket_id, customer_id: data.customer_id },
    message: made.length ? `Made: ${made.join(", ")}` : "Nothing new to make",
  };
}

/** The chosen client's sites and contacts (for the form's pickers). */
export async function clientPickers(customerId: string): Promise<Result<{ sites: { id: string; name: string }[]; contacts: { id: string; name: string }[] }>> {
  if (!(await crmEditor())) return fail(NO_CRM);
  if (!/^[0-9a-f-]{36}$/i.test(customerId)) return fail("Choose a client");
  const supabase = await createClient();
  return { ok: true, data: await loadClientPickers(supabase, customerId) };
}
