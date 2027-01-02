import { ChevronLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/layout/page-header";
import { ImportView } from "@/components/tenders/import-view";
import { SKIP_OFFLINE_META } from "@/lib/access/account";
import { requireActiveProfile } from "@/lib/auth/session";
import { loadStaffPeople } from "@/lib/data/crm";
import { loadImportPage, tendersReady } from "@/lib/data/tenders";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Import tenders" };

/** Import Scott's list (staff with tender.create; each row is checked against the importer's own access). */
export default async function ImportTendersPage() {
  const me = await requireActiveProfile();
  if (!(await tendersReady())) redirect("/tenders");
  const supabase = await createClient();
  const { data: rights } = await supabase.rpc("tender_inbox_rights");
  if (!rights?.create) redirect("/tenders");
  const isAdmin = me.role === "admin";
  const [page, people] = await Promise.all([loadImportPage(supabase, isAdmin), loadStaffPeople(supabase)]);
  return (
    <>
      <meta name={SKIP_OFFLINE_META.name} content={SKIP_OFFLINE_META.content} />
      <Link href="/tenders" className="-ml-2 mb-1 inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-sm text-muted-foreground hover:text-foreground">
        <ChevronLeft className="size-4" aria-hidden /> Tenders
      </Link>
      <PageHeader title="Import tenders" description="Bring in the applicable tenders Scott found on e-PPS. Orion doesn't read e-PPS itself, register, bid or contact anyone." />
      <ImportView logs={page.logs} tokens={page.tokens} isAdmin={isAdmin} names={Object.fromEntries(people.map((p) => [p.id, p.name]))} />
    </>
  );
}
