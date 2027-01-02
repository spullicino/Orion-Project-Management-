import { ChevronLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/layout/page-header";
import { ChecklistTemplates, type TemplateRow } from "@/components/tenders/checklist-templates";
import { SKIP_OFFLINE_META } from "@/lib/access/account";
import { requireRole } from "@/lib/auth/session";
import { workflowReady } from "@/lib/data/tenders";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Submission checklists" };

/** The submission checklist templates (administrators): a general one, and one per category if wanted. */
export default async function ChecklistTemplatesPage() {
  await requireRole("admin");
  if (!(await workflowReady())) redirect("/tenders");
  const supabase = await createClient();
  const [templates, items, categories] = await Promise.all([
    supabase.from("tender_checklist_templates").select("id, name, category_id, archived_at").order("archived_at", { nullsFirst: true }).order("name"),
    supabase.from("tender_checklist_template_items").select("template_id, position, title, kind, required, hint").order("position"),
    supabase.rpc("tender_categories"),
  ]);
  const rows: TemplateRow[] = (templates.data ?? []).map((t) => ({
    ...t,
    items: (items.data ?? []).filter((i) => i.template_id === t.id).map((i) => ({ title: i.title, kind: i.kind as "document" | "step", required: i.required, hint: i.hint ?? "" })),
  }));
  return (
    <>
      <meta name={SKIP_OFFLINE_META.name} content={SKIP_OFFLINE_META.content} />
      <Link href="/tenders" className="-ml-2 mb-1 inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-sm text-muted-foreground hover:text-foreground">
        <ChevronLeft className="size-4" aria-hidden /> Tenders
      </Link>
      <PageHeader
        title="Submission checklists"
        description="Accepting a tender adds the checklist for its category, or the general one. The approver signs off the bid once every required item is ticked."
      />
      <ChecklistTemplates templates={rows} categories={((categories.data ?? []) as { id: string; name: string; archived: boolean }[]).filter((c) => !c.archived)} />
    </>
  );
}
