import type { Metadata } from "next";
import { ProjectFiles } from "@/components/diary/project-files";
import { requireActiveProfile } from "@/lib/auth/session";
import { getProjectFiles } from "@/lib/data/diary";

export const metadata: Metadata = { title: "Files" };

/** Every file posted on the project's daily updates (PDFs, drawings, documents), newest first. */
export default async function FilesPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  await requireActiveProfile();
  const { files, ready } = await getProjectFiles({ project: projectId });
  return <ProjectFiles projectId={projectId} initial={files} ready={ready} />;
}
