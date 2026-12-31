import { ListChecks, Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { DatabaseUpdateNotice } from "@/components/database-update-notice";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ProjectsBrowser } from "@/components/projects/projects-browser";
import { can } from "@/lib/auth/roles";
import { requireActiveProfile } from "@/lib/auth/session";
import { DatabaseUpdateNeeded } from "@/lib/data/db-errors";
import { listProjects } from "@/lib/data/projects";

export const metadata: Metadata = { title: "Projects" };

export default async function ProjectsPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const [{ view }, me] = await Promise.all([searchParams, requireActiveProfile()]);
  const isManager = can.createProjects(me.role);
  const templates = view === "templates" && isManager;
  let projects: Awaited<ReturnType<typeof listProjects>>;
  try {
    // Every project you can see, archived included: the views (Active, At risk, On hold, Closed, All)
    // are worked out on the page, so their numbers are the lists they open.
    projects = await listProjects({ archived: !templates, templates });
  } catch (e) {
    if (e instanceof DatabaseUpdateNeeded) {
      return (
        <>
          <PageHeader title="Projects" />
          <DatabaseUpdateNotice isAdmin={me.role === "admin"} />
        </>
      );
    }
    throw e;
  }

  return (
    <>
      <PageHeader
        title="Projects"
        actions={
          <>
            <Button asChild variant="outline">
              <Link href="/my-tasks">
                <ListChecks aria-hidden /> My Tasks
              </Link>
            </Button>
            {isManager && (
              <Button asChild>
                <Link href="/projects/new">
                  <Plus aria-hidden /> New project
                </Link>
              </Button>
            )}
          </>
        }
      />

      <ProjectsBrowser
        projects={projects}
        templates={templates}
        canSeeTemplates={isManager}
        empty={
          <Card>
            <CardContent className="py-12 text-center text-muted-foreground">
              {templates
                ? "No templates yet. Open a project, go to Settings and choose “Save as template”."
                : isManager
                  ? "No projects yet. Create the first one with “New project”."
                  : "You haven't been added to any projects yet. Ask a manager to add you."}
            </CardContent>
          </Card>
        }
      />
    </>
  );
}
