import type { Metadata } from "next";
import { MaintenanceView } from "@/components/aftersales/maintenance-view";
import { loadLookups } from "@/lib/data/aftersales";
import { canManageMaint, loadMaintList, presetFromProject } from "@/lib/data/maintenance";
import { hasRole } from "@/lib/auth/roles";
import { requireModule } from "@/lib/modules";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Maintenance · Aftersales" };
const maltaToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Malta" }).format(new Date());
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function MaintenancePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { profile, level } = await requireModule("aftersales");
  const sp = await searchParams;
  const supabase = await createClient();
  const [plans, lookups, { data: projects }] = await Promise.all([
    loadMaintList(supabase),
    loadLookups(supabase),
    supabase.from("projects").select("id, name").eq("is_template", false).order("name"),
  ]);
  if (!plans) {
    return (
      <div className="rounded-xl border border-dashed p-6 text-sm">
        <p className="font-medium">Maintenance needs database update 0056.</p>
        <p className="mt-1 text-muted-foreground">An administrator runs it once in Supabase → SQL Editor.</p>
      </div>
    );
  }
  const canManage = canManageMaint(profile.role, level);
  const preset =
    sp.new === "1" ? (sp.project && UUID.test(sp.project) ? await presetFromProject(supabase, sp.project, lookups) : {}) : null;
  return (
    <MaintenanceView
      plans={plans}
      lookups={lookups}
      projects={projects ?? []}
      canManage={canManage}
      canBook={hasRole(profile.role, "technician")}
      meId={profile.id}
      today={maltaToday()}
      preset={preset}
    />
  );
}
