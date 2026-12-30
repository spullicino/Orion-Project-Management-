import { notFound } from "next/navigation";
import { previewBoard } from "@/dev/fixtures";
import { PreviewClient } from "@/dev/preview-client";
import { DevMain } from "@/dev/dev-main";
import { ProjectTabs } from "@/components/board/project-tabs";

/** Development-only visual preview of the board with sample data (no database needed). */
export default async function BoardPreview({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; role?: string; shell?: string }>;
}) {
  if (process.env.NODE_ENV !== "development") notFound();
  const { view, role, shell } = await searchParams;
  return (
    <DevMain shell={shell === "1"} className="mx-auto max-w-6xl px-4 py-6 md:px-8">
      <h1 className="mb-4 text-2xl font-bold">{previewBoard.project.name}</h1>
      <ProjectTabs projectId={previewBoard.project.id} canManage={role !== "basic"} />
      <PreviewClient view={view} manager={role !== "basic"} />
    </DevMain>
  );
}
