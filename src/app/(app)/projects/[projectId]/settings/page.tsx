import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ProjectBudgetCard } from "@/components/attendance/project-budget-card";
import { ProjectSiteCard } from "@/components/attendance/project-site-card";
import { ProjectForm } from "@/components/projects/project-form";
import { createClient } from "@/lib/supabase/server";
import { ColumnsCard, MembersCard, StatusesCard, TemplateAndDangerCard } from "@/components/projects/project-settings";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { hasRole } from "@/lib/auth/roles";
import { requireRole } from "@/lib/auth/session";
import { canManageMaint } from "@/lib/data/maintenance";
import { getBoard, listActivePeople, listCustomerOptions } from "@/lib/data/projects";
import { getModuleLevel } from "@/lib/modules";

export const metadata: Metadata = { title: "Project settings" };

export default async function ProjectSettingsPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const me = await requireRole("manager");
  const supabase = await createClient();
  const [board, clients, people, sites, budget, asLevel] = await Promise.all([
    getBoard(projectId),
    listCustomerOptions(),
    listActivePeople(),
    // The project's site(s) for Time & Attendance (none before database updates 0040/0043).
    supabase
      .from("ta_locations")
      .select("id, name, lat, lng, radius_m, active")
      .eq("project_id", projectId)
      .order("created_at")
      .then((r) => (r.error ? [] : (r.data ?? []))),
    // Budget hours (database update 0044; undefined before it, and the card is hidden).
    supabase
      .from("projects")
      .select("budget_hours")
      .eq("id", projectId)
      .maybeSingle()
      .then((r) => (r.error ? undefined : r.data?.budget_hours == null ? null : Number(r.data.budget_hours))),
    getModuleLevel(me, "aftersales"),
  ]);
  if (!board) notFound();
  return (
    <div className="grid max-w-3xl gap-5">
      <Card>
        <CardHeader>
          <CardTitle>Project details</CardTitle>
        </CardHeader>
        <CardContent>
          <ProjectForm key={board.project.id} mode="edit" project={board.project} customers={clients} canMaintain={canManageMaint(me.role, asLevel)} />
        </CardContent>
      </Card>
      {budget !== undefined && <ProjectBudgetCard key={String(budget)} projectId={board.project.id} budgetHours={budget} />}
      <ProjectSiteCard key={sites.map((x) => `${x.id}${x.lat}${x.lng}${x.radius_m}`).join("|")} projectId={board.project.id} sites={sites} />
      <MembersCard
        board={board}
        people={people.map((p) => ({ id: p.id, first_name: p.first_name, last_name: p.last_name, email: p.email, avatar_src: p.avatar_src, role: p.role }))}
      />
      <StatusesCard board={board} />
      <ColumnsCard board={board} />
      <TemplateAndDangerCard board={board} isAdmin={hasRole(me.role, "admin")} />
    </div>
  );
}
