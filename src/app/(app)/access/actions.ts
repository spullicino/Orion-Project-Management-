"use server";

import { revalidatePath } from "next/cache";
import { endOfDay } from "@/lib/access/model";
import { requireRole } from "@/lib/auth/session";
import { missingTable } from "@/lib/data/access";
import { createClient } from "@/lib/supabase/server";
import { requestSchema } from "@/lib/validation/access";

/**
 * Managers: ask an administrator for access for a person or a team (database update 0075). Managers can't
 * give access themselves — the database refuses it — so this only ever makes a "pending" request.
 */
type Result = { ok: true } | { ok: false; error: string };
const fail = (msg: string): { ok: false; error: string } => ({ ok: false, error: missingTable(msg) ? "Run database update 0075 first." : msg.replace(/^.*?ERROR:\s*/, "") });

export async function askForAccess(raw: unknown): Promise<Result> {
  const me = await requireRole("manager");
  const parsed = requestSchema.safeParse(raw);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Please check the form");
  const r = parsed.data;
  if (r.scopeType === "team" && r.teamId === null && !r.scopeId) return fail("Choose the team");
  const supabase = await createClient();
  const { error } = await supabase.from("access_requests").insert({
    id: r.id, // the form's own id: tapping twice (or a retry) can't ask twice
    requested_by: me.id,
    for_user: r.userId,
    for_team: r.teamId,
    permissions: r.permissions,
    scope_type: r.scopeType,
    scope_id: r.scopeType === "module" ? "tenders" : r.scopeId,
    max_value: r.maxValue,
    expires_at: endOfDay(r.endDate),
    reason: r.reason,
  });
  // The same id again = it was already sent (a retry): that's fine.
  if (error && !/duplicate key|access_requests_pkey/.test(error.message)) return fail(error.message);
  revalidatePath("/access");
  revalidatePath("/admin/access", "layout");
  return { ok: true };
}

export async function withdrawRequest(requestId: string): Promise<Result> {
  const me = await requireRole("manager");
  if (!/^[0-9a-f-]{36}$/i.test(requestId)) return fail("Invalid request");
  const supabase = await createClient();
  const { data, error } = await supabase.from("access_requests").update({ status: "withdrawn" }).eq("id", requestId).eq("requested_by", me.id).eq("status", "pending").select("id");
  if (error) return fail(error.message);
  if (!data?.length) return fail("That request has already been decided.");
  revalidatePath("/access");
  revalidatePath("/admin/access", "layout");
  return { ok: true };
}
