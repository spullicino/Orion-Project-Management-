"use server";

import { revalidatePath } from "next/cache";
import { requireActiveProfile } from "@/lib/auth/session";
import { getModuleLevel } from "@/lib/modules";
import { createClient } from "@/lib/supabase/server";
import { termsSchema } from "@/lib/validation/quotes";

/** The quote terms library (0081): CRM managers and administrators (the database's rule too). */
type Result = { ok: true } | { ok: false; error: string };

export async function saveTerms(input: unknown): Promise<Result> {
  const me = await requireActiveProfile();
  const level = await getModuleLevel(me, "crm");
  if (me.role !== "admin" && level !== "manager") return { ok: false, error: "Only CRM managers and administrators can change the terms library." };
  const p = termsSchema.safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Please check" };
  const v = p.data;
  const supabase = await createClient();
  const row = { kind: v.kind, title: v.title, body: v.body, archived_at: v.archived ? new Date().toISOString() : null };
  const { error } = v.id ? await supabase.from("quote_terms_library").update(row as never).eq("id", v.id) : await supabase.from("quote_terms_library").insert(row as never);
  if (error) {
    if (/does not exist|schema cache/i.test(error.message)) return { ok: false, error: "Run database update 0081 first." };
    if (/row-level security|permission denied/.test(error.message)) return { ok: false, error: "Only CRM managers and administrators can change the terms library." };
    return { ok: false, error: error.message };
  }
  revalidatePath("/crm/quotes/terms");
  revalidatePath("/crm/quotes", "layout");
  return { ok: true };
}
