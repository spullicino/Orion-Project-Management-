"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { Result } from "@/app/(app)/projects/actions";
import { getCurrentProfile } from "@/lib/auth/session";
import { getModuleLevel } from "@/lib/modules";
import { createClient } from "@/lib/supabase/server";
import { maintDoneSchema, maintEquipmentSchema, maintPlanSchema } from "@/lib/validation/aftersales";

const fail = (error: string): Result<never> => ({ ok: false, error });
const uuid = z.string().uuid();
const first = (e: z.ZodError) => e.issues[0]?.message ?? "Check the details";
const friendly = (m: string) =>
  /undated_since|chased_at|null value in column "next_due"/.test(m)
    ? "Run database update 0062 first."
    : /auto_job|reminded_due|as_maint_report|queue_maint/.test(m) && /does not exist|schema cache|Could not find/.test(m)
    ? "Run database update 0057 first."
    : /as_maint|maint_/.test(m) && /does not exist|schema cache|Could not find/.test(m)
    ? "Run database update 0056 first."
    : /row-level security|permission denied/.test(m)
      ? "Only administrators and managers with Aftersales can change maintenance plans."
      : m;

/** Signed in, active and has Aftersales. `manage`: also an administrator, a manager, or an Aftersales manager. */
async function member(manage = false) {
  const me = await getCurrentProfile();
  if (!me || me.status !== "active") return null;
  const level = await getModuleLevel(me, "aftersales");
  if (!level) return null;
  if (manage && !(level === "manager" || me.role === "admin" || me.role === "manager")) return null;
  return me;
}
const NO_ACCESS = "You don't have access to Aftersales.";
const MANAGERS = "Only administrators and managers with Aftersales can change maintenance plans.";
const refresh = (planId?: string) => {
  revalidatePath("/aftersales/maintenance");
  if (planId) revalidatePath(`/aftersales/maintenance/${planId}`);
};

export async function savePlan(id: string | null, input: unknown): Promise<Result<{ id: string }>> {
  const me = await member(true);
  if (!me) return fail(MANAGERS);
  if (id && !uuid.safeParse(id).success) return fail("Invalid plan");
  const parsed = maintPlanSchema.safeParse(input);
  if (!parsed.success) return fail(first(parsed.error));
  const v = parsed.data;
  const { auto_job, ...rest } = v;
  // Only sent when switched on (or off again), so saving works before database update 0057.
  const row = { ...rest, ...(auto_job !== undefined ? { auto_job: v.kind !== "renewal" && auto_job } : {}), notes: v.notes ?? null, supplier: v.kind === "renewal" ? (v.supplier ?? null) : null, reference: v.kind === "renewal" ? (v.reference ?? null) : null, notice_days: v.kind === "renewal" ? v.notice_days : null };
  const supabase = await createClient();
  if (id) {
    const { error } = await supabase.from("as_maint_plans").update(row).eq("id", id);
    if (error) return fail(friendly(error.message));
    refresh(id);
    return { ok: true, data: { id }, message: "Plan saved" };
  }
  const { data, error } = await supabase.from("as_maint_plans").insert({ ...row, created_by: me.id }).select("id").single();
  if (error || !data) return fail(friendly(error?.message ?? "Couldn't save"));
  refresh();
  return { ok: true, data: { id: data.id }, message: "Plan added" };
}

export async function setPlanStatus(id: string, status: "active" | "paused" | "ended"): Promise<Result> {
  if (!(await member(true))) return fail(MANAGERS);
  if (!uuid.safeParse(id).success || !["active", "paused", "ended"].includes(status)) return fail("Invalid plan");
  const supabase = await createClient();
  const { error } = await supabase.from("as_maint_plans").update({ status }).eq("id", id);
  if (error) return fail(friendly(error.message));
  refresh(id);
  return { ok: true };
}

/** Fill in the date once the client confirms it (for plans saved with "Date to confirm"). */
export async function setPlanDate(id: string, date: string): Promise<Result> {
  if (!(await member(true))) return fail(MANAGERS);
  if (!uuid.safeParse(id).success) return fail("Invalid plan");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) return fail("Choose a date");
  const supabase = await createClient();
  const { error } = await supabase.from("as_maint_plans").update({ next_due: date }).eq("id", id);
  if (error) return fail(friendly(error.message));
  refresh(id);
  return { ok: true, message: "Date set" };
}

export async function deletePlan(id: string): Promise<Result> {
  if (!(await member(true))) return fail(MANAGERS);
  if (!uuid.safeParse(id).success) return fail("Invalid plan");
  const supabase = await createClient();
  const { error } = await supabase.from("as_maint_plans").delete().eq("id", id);
  if (error) return fail(friendly(error.message));
  refresh();
  return { ok: true };
}

export async function saveEquipment(id: string | null, input: unknown): Promise<Result> {
  if (!(await member(true))) return fail(MANAGERS);
  if (id && !uuid.safeParse(id).success) return fail("Invalid equipment");
  const parsed = maintEquipmentSchema.safeParse(input);
  if (!parsed.success) return fail(first(parsed.error));
  const { plan_id, ...v } = parsed.data;
  const row = { location: v.location ?? null, kind: v.kind, size: v.size ?? null, serial: v.serial ?? null, manufactured: v.manufactured ?? null, last_service: v.last_service ?? null, next_test: v.next_test ?? null, status: v.status, notes: v.notes ?? null };
  const supabase = await createClient();
  if (id) {
    const { error } = await supabase.from("as_maint_equipment").update(row).eq("id", id).eq("plan_id", plan_id);
    if (error) return fail(friendly(error.message));
  } else {
    const { data: last } = await supabase.from("as_maint_equipment").select("position").eq("plan_id", plan_id).order("position", { ascending: false }).limit(1).maybeSingle();
    const { error } = await supabase.from("as_maint_equipment").insert({ ...row, plan_id, position: (last?.position ?? -1) + 1 });
    if (error) return fail(friendly(error.message));
  }
  refresh(plan_id);
  return { ok: true };
}

export async function deleteEquipment(id: string, planId: string): Promise<Result> {
  if (!(await member(true))) return fail(MANAGERS);
  if (!uuid.safeParse(id).success || !uuid.safeParse(planId).success) return fail("Invalid equipment");
  const supabase = await createClient();
  const { error } = await supabase.from("as_maint_equipment").delete().eq("id", id).eq("plan_id", planId);
  if (error) return fail(friendly(error.message));
  refresh(planId);
  return { ok: true };
}

/** Done: a history line, the serviced equipment, and the next date (worked out by the database). */
export async function markPlanDone(input: unknown): Promise<Result<{ next: string | null }>> {
  if (!(await member())) return fail(NO_ACCESS);
  const parsed = maintDoneSchema.safeParse(input);
  if (!parsed.success) return fail(first(parsed.error));
  const v = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("as_maint_done", { p_plan: v.plan_id, p_done_on: v.done_on, p_notes: v.notes || null, p_equipment: v.equipment });
  if (error) return fail(friendly(error.message));
  refresh(v.plan_id);
  return { ok: true, data: { next: (data as string | null) ?? null } };
}

/** An Aftersales ticket with a visit for the person the plan is given to (or the one already open). */
export async function createMaintJob(planId: string): Promise<Result<{ number: number }>> {
  if (!(await member(true))) return fail(MANAGERS);
  if (!uuid.safeParse(planId).success) return fail("Invalid plan");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("as_maint_create_job", { p_plan: planId });
  if (error || data == null) return fail(friendly(error?.message ?? "Couldn't create the job"));
  refresh(planId);
  revalidatePath("/", "layout"); // ticket badge
  return { ok: true, data: { number: data as number } };
}

/** Remove a wrong history line (managers). The plan's dates aren't changed back. */
export async function deleteHistory(id: string, planId: string): Promise<Result> {
  if (!(await member(true))) return fail(MANAGERS);
  if (!uuid.safeParse(id).success || !uuid.safeParse(planId).success) return fail("Invalid line");
  const supabase = await createClient();
  const { error } = await supabase.from("as_maint_history").delete().eq("id", id).eq("plan_id", planId);
  if (error) return fail(friendly(error.message));
  refresh(planId);
  return { ok: true };
}
