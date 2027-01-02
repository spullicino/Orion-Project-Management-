import type { Metadata } from "next";
import { CategoriesView } from "@/components/crm/categories-view";
import { PageHeader } from "@/components/layout/page-header";
import { loadCategories, loadStaffPeople } from "@/lib/data/crm";
import { requireCrm } from "@/lib/modules";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Work categories · CRM" };

/** The work categories (ELV, CCTV, fire, MEP…). Everyone with CRM sees them; administrators set owners. */
export default async function CategoriesPage() {
  const { profile } = await requireCrm();
  const supabase = await createClient();
  const admin = profile.role === "admin";
  const [categories, people, { data: teams }] = await Promise.all([
    loadCategories(supabase),
    loadStaffPeople(supabase),
    admin ? supabase.from("access_teams").select("id, name").is("archived_at", null).order("name") : Promise.resolve({ data: [] as { id: string; name: string }[] }),
  ]);
  return (
    <>
      <PageHeader title="Work categories" description="The kinds of work Orion does. Each has an owner, a backup, an approver and a team — tenders and opportunities will be routed by them." />
      <div className="max-w-3xl">
        <CategoriesView categories={categories} people={people} teams={teams ?? []} canEdit={admin} />
      </div>
    </>
  );
}
