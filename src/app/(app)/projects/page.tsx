import { FolderKanban, ListChecks, Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { DatabaseUpdateNotice } from "@/components/database-update-notice";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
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
          <EmptyState
            icon={FolderKanban}
            title={isManager ? "No projects yet" : "You haven't been added to any projects yet"}
            description={isManager ? "A project holds its task board, daily updates, materials and files. Start one from scratch or from a template." : "Projects show here once a manager adds you to one. Tasks given to you are in My Tasks meanwhile."}
            action={isManager ? { label: "New project", icon: Plus, href: "/projects/new" } : { label: "View assigned tasks", icon: ListChecks, href: "/my-tasks" }}
          />
        }
      />
    </>
  );
}
