import type { Metadata } from "next";
import { PageHeader } from "@/components/layout/page-header";
import { TemplatesLibrary } from "@/components/templates/templates-library";
import { requireActiveProfile } from "@/lib/auth/session";
import { listTemplates, templateRights } from "@/lib/data/templates";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Templates" };

/** Reusable starting points (Prompt 21): my own, and the company's for what I can create. */
export default async function TemplatesPage() {
  const me = await requireActiveProfile();
  const supabase = await createClient();
  const [rights, templates, { data: people }, { data: cats }] = await Promise.all([
    templateRights(me),
    listTemplates({ archived: true }),
    supabase.from("profiles").select("id, first_name, last_name").eq("status", "active"),
    supabase.from("as_categories").select("id, name"),
  ]);
  return (
    <>
      <PageHeader
        title="Templates"
        description="Stop retyping the same tasks, tickets, updates and requests. A template fills the normal form for you to check — nothing is created until you press Create, Post or Request."
      />
      <TemplatesLibrary
        templates={templates}
        rights={rights}
        meId={me.id}
        role={me.role}
        people={(people ?? []).map((p) => ({ id: p.id, name: `${p.first_name} ${p.last_name}`.trim() }))}
        categories={(cats ?? []).map((c) => ({ id: c.id, name: c.name }))}
      />
    </>
  );
}
