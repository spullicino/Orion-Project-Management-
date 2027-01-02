import { ChevronLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { QuoteBuilder } from "@/components/crm/quote-builder";
import { SKIP_OFFLINE_META } from "@/lib/access/account";
import { loadQuote, loadQuoteSending, loadTermsLibrary, quotesReady } from "@/lib/data/quotes";
import { requireCrm } from "@/lib/modules";
import { createClient } from "@/lib/supabase/server";

const nowMs = () => Date.now();
export const metadata: Metadata = { title: "Quote · CRM" };

/** One quote: the builder for its current revision, or a locked earlier revision (?rev=…), with its approval and sending step. */
export default async function QuotePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [, { id }, sp] = await Promise.all([requireCrm(), params, searchParams]);
  if (!(await quotesReady())) redirect("/crm/quotes");
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const rev = typeof sp.rev === "string" && /^[0-9a-f-]{36}$/i.test(sp.rev) ? sp.rev : null;
  const supabase = await createClient();
  const data = await loadQuote(supabase, id, rev);
  // Not there, or not one this person may see: the same answer either way.
  if (!data) notFound();
  // Approval, sending and files (0081); null before it — the builder says so.
  const [sending, library] = await Promise.all([
    loadQuoteSending(supabase, data.quote.id, data.revision.id, data.quote.customer_id),
    data.rights.edit ? loadTermsLibrary(supabase) : Promise.resolve([]),
  ]);
  return (
    <>
      {/* Prices and costs: never saved on the device for offline use. */}
      <meta name={SKIP_OFFLINE_META.name} content={SKIP_OFFLINE_META.content} />
      <Link href="/crm/quotes" className="-ml-2 mb-1 inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-sm text-muted-foreground hover:text-foreground">
        <ChevronLeft className="size-4" aria-hidden /> Quotes
      </Link>
      {/* A new key per revision and version: after "New revision" or a reload the builder starts fresh. */}
      <QuoteBuilder key={`${data.revision.id}-${data.revision.version}-${data.quote.status}-${data.revision.status}`} data={data} nowMs={nowMs()} sending={sending} library={library} />
    </>
  );
}
