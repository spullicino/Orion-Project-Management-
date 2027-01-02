import { ChevronLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { PageHeader } from "@/components/layout/page-header";
import { TenderView } from "@/components/tenders/tender-view";
import { isStaff, SKIP_OFFLINE_META } from "@/lib/access/account";
import { requireAccount } from "@/lib/auth/session";
import { loadQuotes, quotesReady } from "@/lib/data/quotes";
import { loadTender, tendersReady, workflowReady } from "@/lib/data/tenders";
import { createClient } from "@/lib/supabase/server";
import { tenderRef } from "@/lib/tenders";

export const metadata: Metadata = { title: "Tender" };
const nowMs = () => Date.now();

/** One tender. Tender-only / external people only for a tender they're on; never saved for offline use. */
export default async function TenderPage({ params }: { params: Promise<{ id: string }> }) {
  const [me, { id }] = await Promise.all([requireAccount(), params]);
  if (!(await tendersReady())) redirect("/tenders");
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient();
  const staff = isStaff(me);
  const data = await loadTender(supabase, id, staff, await workflowReady());
  // Not there, or not one this person may see: the same answer either way.
  if (!data) notFound();
  data.isAdmin = me.role === "admin";
  const t = data.tender;
  // 25A: price the bid as a quote on its opportunity (staff who see the opportunity; database update 0080).
  const quote =
    staff && data.opportunity && (await quotesReady())
      ? { existing: (await loadQuotes(supabase, { opportunity: data.opportunity.id, limit: 20 })).filter((q) => q.tender_id === id), newHref: `/crm/quotes/new?tender=${id}` }
      : null;
  return (
    <>
      <meta name={SKIP_OFFLINE_META.name} content={SKIP_OFFLINE_META.content} />
      <Link href="/tenders" className="-ml-2 mb-1 inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-sm text-muted-foreground hover:text-foreground">
        <ChevronLeft className="size-4" aria-hidden /> Tenders
      </Link>
      <PageHeader title={t.title} description={`${tenderRef(t.number)} · ${t.reference}${t.authority ? ` · ${t.authority}` : ""}`} />
      <TenderView data={data} me={me.id} staff={staff} nowMs={nowMs()} quote={quote ? { ids: quote.existing.map((q) => ({ id: q.id, number: q.number })), newHref: quote.newHref } : null} />
    </>
  );
}
