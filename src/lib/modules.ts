import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { requireActiveProfile } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import type { Profile } from "@/types/database";

/** Parts of the app only some people can use. Administrators always can. */
export type ModuleName = "aftersales" | "attendance" | "crm";
/** agent: uses it · viewer: sees but changes nothing (Time & Attendance: HR; CRM: read only) · manager: everything. */
export type ModuleLevel = "agent" | "viewer" | "manager";

export const MODULES: Record<ModuleName, { label: string; description: string }> = {
  aftersales: { label: "Aftersales", description: "Support tickets from customers (support@), customers and their sites." },
  attendance: { label: "Time & Attendance", description: "Punch in and out from the phone, with where it was done; timesheets for managers." },
  crm: { label: "CRM", description: "Clients & sites, notes, follow-ups, data quality (later: pipeline, tenders, quotes)." },
};

/** Is database update 0076 (CRM base) in? Until it is, nobody has CRM and the app looks as before. */
export const crmReady = cache(async (): Promise<boolean> => {
  const supabase = await createClient();
  // A plain GET, not head: true — supabase-js reads the empty 404 a HEAD gets for a missing table as success.
  const { error } = await supabase.from("crm_categories").select("id").limit(1);
  return !error;
});

/**
 * CRM level — the same rule as app.crm_level() in the database: administrators are CRM managers, managers
 * are at least agents, anyone else only with Admin → Modules. Tender-only / external accounts never (staff only).
 */
export function crmLevelFor(role: Profile["role"], granted: ModuleLevel | null): ModuleLevel | null {
  if (role === "admin") return "manager";
  if (granted === "manager") return "manager";
  if (role === "manager") return "agent";
  return granted;
}

/** This person's level in a module, or null (no access — also before database update 0033). */
export const getModuleLevel = cache(async (profile: Pick<Profile, "id" | "role" | "status"> & Partial<Pick<Profile, "account_kind">>, module: ModuleName): Promise<ModuleLevel | null> => {
  if (profile.status !== "active") return null;
  if (profile.account_kind && profile.account_kind !== "staff") return null;
  if (module === "crm" && !(await crmReady())) return null;
  if (profile.role === "admin") return "manager";
  const supabase = await createClient();
  const { data, error } = await supabase.from("module_access").select("level").eq("user_id", profile.id).eq("module", module).maybeSingle();
  const granted = error || !data ? null : (data.level as ModuleLevel);
  return module === "crm" ? crmLevelFor(profile.role, granted) : granted;
});

/** Does this level reach the minimum? viewer = viewer or manager. */
export const levelAtLeast = (level: ModuleLevel | null, minimum: ModuleLevel) =>
  !!level && (minimum === "agent" || level === "manager" || (minimum === "viewer" && level === "viewer"));

/** Pages and actions of a module: signed in, active and allowed — otherwise back to Home. */
export async function requireModule(module: ModuleName, minimum: ModuleLevel = "agent"): Promise<{ profile: Profile; level: ModuleLevel }> {
  const profile = await requireActiveProfile();
  const level = await getModuleLevel(profile, module);
  if (!level || !levelAtLeast(level, minimum)) redirect("/home?denied=1");
  return { profile, level };
}

/** CRM pages: signed in, staff and with CRM (database update 0076) — otherwise back to Home. */
export async function requireCrm(minimum: "viewer" | "agent" | "manager" = "viewer"): Promise<{ profile: Profile; level: ModuleLevel }> {
  const profile = await requireActiveProfile();
  const level = await getModuleLevel(profile, "crm");
  const ok = !!level && (minimum === "viewer" || (minimum === "agent" ? level !== "viewer" : level === "manager"));
  if (!ok) redirect("/home?denied=1");
  return { profile, level: level! };
}
