import "server-only";
import type { PlanPreset } from "@/components/aftersales/maint-plan-dialog";
import type { createClient } from "@/lib/supabase/server";
import type { AsLookups, MaintListItem } from "@/types/aftersales";
import type { AppRole } from "@/types/database";

type Db = Awaited<ReturnType<typeof createClient>>;

/** Administrators, managers, and Aftersales managers set up plans (same rule as app.as_maint_manager()). */
export const canManageMaint = (role: AppRole, level: string | null) => !!level && (level === "manager" || role === "admin" || role === "manager");

/** All plans for the list. null when database update 0056 hasn't been run. */
export async function loadMaintList(supabase: Db): Promise<MaintListItem[] | null> {
  const { data, error } = await supabase.rpc("as_maint_list");
  if (error) return null;
  return (data as MaintListItem[] | null) ?? [];
}

/** "Set up maintenance" from a finished project: its Aftersales site and customer when there is one, or the customer linked to its client. */
export async function presetFromProject(supabase: Db, projectId: string, lookups: AsLookups): Promise<PlanPreset | null> {
  const { data: project } = await supabase.from("projects").select("id, name, client_id").eq("id", projectId).maybeSingle();
  if (!project) return null;
  const site = lookups.sites.find((s) => s.project_id === project.id);
  const customer = site
    ? lookups.customers.find((c) => c.id === site.customer_id)
    : project.client_id
      ? lookups.customers.find((c) => c.client_id === project.client_id)
      : undefined;
  return {
    customer: customer ? { id: customer.id, name: customer.name } : undefined,
    siteId: site?.id,
    projectId: project.id,
    title: `Maintenance – ${project.name}`,
  };
}
