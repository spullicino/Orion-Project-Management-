import "server-only";
import { hasRole } from "@/lib/auth/roles";
import type { Profile } from "@/types/database";
import { getModuleLevel } from "@/lib/modules";
import { createClient } from "@/lib/supabase/server";
import { TEMPLATE_KINDS, type TemplateKind, type TemplateRow } from "@/lib/templates/model";

/** What this person may do with each kind of template (mirrors the database's rules, 0074). */
export type TemplateRights = Record<TemplateKind, { use: boolean; company: boolean }>;

export async function templateRights(me: Pick<Profile, "id" | "role" | "status">): Promise<TemplateRights> {
  const active = me.status === "active";
  const manager = hasRole(me.role, "manager");
  const tech = hasRole(me.role, "technician");
  const as = active ? await getModuleLevel(me, "aftersales") : null;
  const out = {} as TemplateRights;
  for (const k of TEMPLATE_KINDS) {
    const use = active && (k === "project" ? manager : k === "ticket" ? !!as : tech);
    out[k] = { use, company: use && (manager || (k === "ticket" && as === "manager")) };
  }
  return out;
}

/**
 * Templates this person can see (the database only returns their own personal ones and the company
 * ones for record types they can make). Archived ones only when asked (the library), never in pickers.
 */
export async function listTemplates(opts: { kind?: TemplateKind; archived?: boolean } = {}): Promise<TemplateRow[]> {
  const supabase = await createClient();
  let q = supabase.from("templates").select("id, kind, scope, owner_id, name, note, body, archived_at, updated_at").order("name");
  if (opts.kind) q = q.eq("kind", opts.kind);
  if (!opts.archived) q = q.is("archived_at", null);
  const { data, error } = await q;
  // Before database update 0074 there are simply no templates.
  if (error) return [];
  return (data ?? []) as TemplateRow[];
}
