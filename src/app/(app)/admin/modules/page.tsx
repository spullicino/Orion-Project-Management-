import { keepStaff } from "@/lib/access/account";
import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ModulesView } from "@/components/admin/modules-view";
import { DatabaseUpdateNotice } from "@/components/database-update-notice";
import { PageHeader } from "@/components/layout/page-header";
import { requireRole } from "@/lib/auth/session";
import { crmReady } from "@/lib/modules";
import { createClient } from "@/lib/supabase/server";
import { fullName } from "@/lib/utils";

export const metadata: Metadata = { title: "Modules" };

/** Administrators: who can use each module (e.g. Aftersales). */
export default async function ModulesPage() {
  await requireRole("admin");
  const supabase = await createClient();
  const [{ data: people }, access, crm] = await Promise.all([
    supabase.from("profiles").select("*").eq("status", "active").order("first_name").then((r) => ({ ...r, data: keepStaff(r.data) })),
    supabase.from("module_access").select("user_id, module, level"),
    crmReady(),
  ]);
  const header = (
    <>
      <Link href="/admin" className="mb-2 inline-flex h-11 items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> Admin
      </Link>
      <PageHeader title="Modules" description="Parts of the app only chosen people can use. Administrators always have full access." />
    </>
  );
  if (access.error) {
    return (
      <>
        {header}
        <DatabaseUpdateNotice isAdmin />
      </>
    );
  }
  return (
    <>
      {header}
      <ModulesView
        crm={crm}
        people={(people ?? []).map((p) => ({ id: p.id, name: fullName(p), role: p.role }))}
        access={(access.data ?? []).map((a) => ({ userId: a.user_id, module: a.module, level: a.level }))}
      />
    </>
  );
}
