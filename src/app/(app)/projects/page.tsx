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
  const [, me] = await Promise.all([searchParams, requireActiveProfile()]);
  const isManager = can.createProjects(me.role);
  let projects: Awaited<ReturnType<typeof listProjects>>;
  let templateList: typeof projects | null = null;
  try {
    // Every project you can see, archived included, and (managers) the templates: the views are worked
    // out on the page, so every tab — Templates too — has the number of the list it opens.
    [projects, templateList] = await Promise.all([listProjects({ archived: true }), isManager ? listProjects({ templates: true }) : Promise.resolve(null)]);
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
        templateList={templateList}
        empty={
          <Card>
            <CardContent className="py-12 text-center text-muted-foreground">
              {isManager
                  ? "No projects yet. Create the first one with “New project”."
                  : "You haven't been added to any projects yet. Ask a manager to add you."}
            </CardContent>
          </Card>
        }
      />
    </>
  );
}
