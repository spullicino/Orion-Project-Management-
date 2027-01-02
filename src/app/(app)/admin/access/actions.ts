"use server";

import { revalidatePath } from "next/cache";
import { endOfDay } from "@/lib/access/model";
import { requireRole } from "@/lib/auth/session";
import { missingTable } from "@/lib/data/access";
import { createClient } from "@/lib/supabase/server";
import { accountKindSchema, decideSchema, extendSchema, grantSchema, revokeSchema, teamMemberSchema, teamSchema } from "@/lib/validation/access";

/**
 * Administrators: give, change and take away access (database update 0075). The database also refuses
 * anyone else (only administrators can write grants, teams and members, or decide requests) and writes
 * every change to the audit log — these checks only give a clear message first.
 */
type Result<T = undefined> = { ok: true; data?: T } | { ok: false; error: string };

const friendly = (msg: string) => {
  if (missingTable(msg) || /access_decide_request|function .* does not exist/.test(msg)) return "Run database update 0075 first.";
  // The database's own sentences are already plain English (raised by its checks).
  return msg.replace(/^.*?ERROR:\s*/, "");
};
const fail = (e: { message: string } | string): { ok: false; error: string } => ({ ok: false, error: friendly(typeof e === "string" ? e : e.message) });
const firstIssue = (e: { issues: { message: string }[] }) => e.issues[0]?.message ?? "Please check the form";

function refresh() {
  revalidatePath("/admin/access", "layout");
  revalidatePath("/access");
}

/** Give access: one row per ticked permission, for a person or a team. */
export async function giveAccess(raw: unknown): Promise<Result<{ created: number }>> {
  await requireRole("admin");
  const parsed = grantSchema.safeParse(raw);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const g = parsed.data;
  const expires_at = endOfDay(g.endDate);
  const scope_id = g.scopeType === "module" ? "tenders" : g.scopeId;
  const supabase = await createClient();
  const rows = g.permissions.map((permission) => ({
    user_id: g.userId,
    team_id: g.teamId,
    permission,
    scope_type: g.scopeType,
    scope_id,
    max_value: g.maxValue,
    expires_at,
    reason: g.reason,
  }));
  const { error } = await supabase.from("access_grants").insert(rows);
  if (error) return fail(error);
  refresh();
  return { ok: true, data: { created: rows.length } };
}

/** Take access away now (kept in the history with the reason). */
export async function revokeAccess(raw: unknown): Promise<Result> {
  const me = await requireRole("admin");
  const parsed = revokeSchema.safeParse(raw);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("access_grants")
    .update({ revoked_at: new Date().toISOString(), revoked_by: me.id, revoke_reason: parsed.data.reason })
    .eq("id", parsed.data.grantId)
    .is("revoked_at", null)
    .select("id");
  if (error) return fail(error);
  if (!data?.length) return fail("That access was already taken away.");
  refresh();
  return { ok: true };
}

/** Change when access ends (tender-only / external access must always end). */
export async function changeEndDate(raw: unknown): Promise<Result> {
  await requireRole("admin");
  const parsed = extendSchema.safeParse(raw);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const supabase = await createClient();
  const { error } = await supabase.from("access_grants").update({ expires_at: endOfDay(parsed.data.endDate) }).eq("id", parsed.data.grantId).is("revoked_at", null);
  if (error) return fail(error);
  refresh();
  return { ok: true };
}

/** Staff / Tender-only / External. Changing it also sets the level to Basic for non-staff (the database insists). */
export async function setAccountKind(raw: unknown): Promise<Result> {
  const me = await requireRole("admin");
  const parsed = accountKindSchema.safeParse(raw);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const { userId, kind } = parsed.data;
  if (userId === me.id && kind !== "staff") return fail("You can't change your own account type.");
  const supabase = await createClient();
  const { error } = await supabase
    .from("profiles")
    .update(kind === "staff" ? { account_kind: kind } : { account_kind: kind, role: "basic" })
    .eq("id", userId);
  if (error) return fail(/account_kind/.test(error.message) && /column/.test(error.message) ? "Run database update 0075 first." : error);
  revalidatePath("/admin");
  refresh();
  return { ok: true };
}

export async function createTeam(raw: unknown): Promise<Result<{ id: string }>> {
  const me = await requireRole("admin");
  const parsed = teamSchema.safeParse(raw);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("access_teams")
    .insert({ name: parsed.data.name, description: parsed.data.description || null, created_by: me.id })
    .select("id")
    .single();
  if (error) return fail(/unique|duplicate/i.test(error.message) ? "There's already a team with that name." : error);
  refresh();
  return { ok: true, data: { id: data.id } };
}

/** Archive (or bring back) a team: an archived team gives nobody anything. Teams are never deleted. */
export async function archiveTeam(teamId: string, archived: boolean): Promise<Result> {
  await requireRole("admin");
  if (!/^[0-9a-f-]{36}$/i.test(teamId)) return fail("Invalid team");
  const supabase = await createClient();
  const { error } = await supabase.from("access_teams").update({ archived_at: archived ? new Date().toISOString() : null }).eq("id", teamId);
  if (error) return fail(/unique|duplicate/i.test(error.message) ? "There's already a team with that name." : error);
  refresh();
  return { ok: true };
}

export async function addTeamMember(raw: unknown): Promise<Result> {
  await requireRole("admin");
  const parsed = teamMemberSchema.safeParse(raw);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const supabase = await createClient();
  const { error } = await supabase
    .from("access_team_members")
    .upsert({ team_id: parsed.data.teamId, user_id: parsed.data.userId, expires_at: endOfDay(parsed.data.endDate) }, { onConflict: "team_id,user_id" });
  if (error) return fail(error);
  refresh();
  return { ok: true };
}

export async function removeTeamMember(raw: unknown): Promise<Result> {
  await requireRole("admin");
  const parsed = teamMemberSchema.pick({ teamId: true, userId: true }).safeParse(raw);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const supabase = await createClient();
  const { error } = await supabase.from("access_team_members").delete().eq("team_id", parsed.data.teamId).eq("user_id", parsed.data.userId);
  if (error) return fail(error);
  refresh();
  return { ok: true };
}

/** Approve (the access is made, as asked or with a changed end date / limit) or reject, with a note. */
export async function decideRequest(raw: unknown): Promise<Result> {
  await requireRole("admin");
  const parsed = decideSchema.safeParse(raw);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const d = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc("access_decide_request", {
    p_request: d.requestId,
    p_approve: d.approve,
    p_note: d.note || null,
    p_expires_at: d.endDate ? endOfDay(d.endDate) : null,
    p_max_value: d.maxValue ?? null,
  });
  if (error) return fail(error);
  refresh();
  return { ok: true };
}
