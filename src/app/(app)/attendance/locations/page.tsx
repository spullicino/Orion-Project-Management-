import type { Metadata } from "next";
import { LocationsView } from "@/components/attendance/locations-view";
import { DatabaseUpdateNotice } from "@/components/database-update-notice";
import { PageHeader } from "@/components/layout/page-header";
import { loadLocations, type TaLocation } from "@/lib/data/attendance";
import { listProjects } from "@/lib/data/projects";
import { requireModule } from "@/lib/modules";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Work locations" };

/** Managers: the office and sites where punches count as "on site". */
export default async function LocationsPage() {
  const { profile } = await requireModule("attendance", "manager");
  const supabase = await createClient();
  let locations: TaLocation[];
  try {
    locations = await loadLocations(supabase);
  } catch {
    return <DatabaseUpdateNotice isAdmin={profile.role === "admin"} />;
  }
  const projects = await listProjects().catch(() => []);
  return (
    <>
      <PageHeader title="Work locations" description="The office and sites. A punch within the distance counts as on site; further away it's flagged for you to check." />
      <LocationsView locations={locations} projects={projects.filter((p) => p.status !== "archived").map((p) => ({ id: p.id, name: p.name }))} />
    </>
  );
}
