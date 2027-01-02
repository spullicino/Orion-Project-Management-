import { ChevronLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { NewQuoteForm } from "@/components/crm/new-quote-form";
import { PageHeader } from "@/components/layout/page-header";
import { loadCategories } from "@/lib/data/crm";
import { quotesReady } from "@/lib/data/quotes";
import { requireCrm } from "@/lib/modules";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "New quote · CRM" };

const one = (v: string | string[] | undefined) => (typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v) ? v : null);

/** A new quote: for an open opportunity, or for a client (the opportunity is then made at stage Quote). */
export default async function NewQuotePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireCrm("agent");
  if (!(await quotesReady())) redirect("/crm/quotes");
  const sp = await searchParams;
  const supabase = await createClient();
  const [opps, customers, categories] = await Promise.all([
    supabase.from("crm_opportunities").select("id, number, title, customer_id, prospect_name").not("stage", "in", "(won,lost)").order("updated_at", { ascending: false }).limit(1000),
    supabase.from("as_customers").select("id, name").is("merged_into_id", null).order("name").limit(5000),
    loadCategories(supabase),
  ]);
  type Tender = { id: string; opportunity_id: string | null };
  const tenderId = one(sp.tender);
  const tender: Tender | null = tenderId ? (((await supabase.from("tenders").select("id, opportunity_id").eq("id", tenderId).maybeSingle()).data as Tender | null) ?? null) : null;
  const names = new Map(((customers.data ?? []) as { id: string; name: string }[]).map((c) => [c.id, c.name]));
  return (
    <>
      <Link href="/crm/quotes" className="-ml-2 mb-1 inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-sm text-muted-foreground hover:text-foreground">
        <ChevronLeft className="size-4" aria-hidden /> Quotes
      </Link>
      <PageHeader title="New quote" description="A quote is always for an opportunity, so the pipeline stays complete." />
      <NewQuoteForm
        opportunities={((opps.data ?? []) as { id: string; number: number; title: string; customer_id: string | null; prospect_name: string | null }[]).map((o) => ({
          id: o.id,
          number: o.number,
          title: o.title,
          who: o.customer_id ? (names.get(o.customer_id) ?? null) : o.prospect_name,
        }))}
        customers={(customers.data ?? []) as { id: string; name: string }[]}
        categories={categories.filter((c) => !c.archived_at).map((c) => ({ id: c.id, name: c.name }))}
        initial={{
          opportunity: one(sp.opportunity) ?? tender?.opportunity_id ?? null,
          client: one(sp.client),
          tender: tender?.opportunity_id ? tender.id : null,
          ticket: one(sp.ticket),
        }}
      />
    </>
  );
}
