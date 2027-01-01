import type { Metadata } from "next";
import { PageHeader } from "@/components/layout/page-header";
import { NewProjectSheet } from "@/components/projects/new-project-sheet";
import { requireRole } from "@/lib/auth/session";
import { listActivePeople, listCustomerOptions, listProjects } from "@/lib/data/projects";

export const metadata: Metadata = { title: "New project" };

export default async function NewProjectPage() {
  const me = await requireRole("manager");
  const [clients, people, projects] = await Promise.all([listCustomerOptions(), listActivePeople(), listProjects({ archived: true })]);
  // Templates are the new kind (Prompt 21, "Use template" in the form). The old template projects are no
  // longer offered here (they're kept, untouched); copying a real project is still possible.
  const sources = projects.filter((p) => !p.is_template).map((p) => ({ id: p.id, name: p.name, is_template: false }));
  return (
    <>
      <PageHeader title="New project" />
      {/* The same create pattern as everywhere: a window on computers, a bottom sheet on phones. */}
      <NewProjectSheet
        customers={clients}
        meId={me.id}
        sources={sources}
        people={people.map((p) => ({ id: p.id, first_name: p.first_name, last_name: p.last_name, email: p.email, avatar_src: p.avatar_src, role: p.role }))}
      />
    </>
  );
}
