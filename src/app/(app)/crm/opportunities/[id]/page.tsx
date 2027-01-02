import { ChevronLeft } from "lucide-react";
import type { Metadata } from "next";
import { SKIP_OFFLINE_META } from "@/lib/access/account";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { OpportunityView } from "@/components/crm/opportunity-view";
import { QuotesCard } from "@/components/crm/quotes-card";
import { PageHeader } from "@/components/layout/page-header";
import { loadOpportunity, pipelineReady } from "@/lib/data/opportunities";
import { loadQuotes, quotesReady } from "@/lib/data/quotes";
import { requireCrm } from "@/lib/modules";
import { oppRef } from "@/lib/opportunities";
import { createClient } from "@/lib/supabase/server";

const nowMs = () => Date.now();
export const metadata: Metadata = { title: "Opportunity · CRM" };

/** One opportunity: stage, details, next action, pricing (pricing grants only), conversion and history. */
export default async function OpportunityPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [{ profile }, { id }, sp] = await Promise.all([requireCrm(), params, searchParams]);
  if (!(await pipelineReady())) redirect("/crm");
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient();
  const data = await loadOpportunity(supabase, id);
  // Not there, or not one this person may see: the same answer either way.
  if (!data) notFound();
  const { opp } = data;
  // Quotes (database update 0080): only once it's in.
  const quotes = (await quotesReady()) ? await loadQuotes(supabase, { opportunity: id }) : null;
  const open = opp.stage !== "won" && opp.stage !== "lost";
  const categoryNames = Object.fromEntries(data.categories.map((c) => [c.id, c.name]));
  return (
    <>
      {/* Pricing: never saved on the device for offline use. */}
      <meta name={SKIP_OFFLINE_META.name} content={SKIP_OFFLINE_META.content} />
      <Link href="/crm" className="-ml-2 mb-1 inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-sm text-muted-foreground hover:text-foreground">
        <ChevronLeft className="size-4" aria-hidden /> Pipeline
      </Link>
      <PageHeader title={opp.title} description={`${oppRef(opp.number)}${data.customerName ? ` · ${data.customerName}` : opp.prospect_name ? ` · ${opp.prospect_name} (prospect)` : ""}`} />
      <OpportunityView
        opp={opp}
        pricing={data.pricing}
        rights={data.rights}
        events={data.events}
        customerName={data.customerName}
        sites={data.sites}
        contacts={data.contacts}
        lists={{ customers: data.customers, categories: data.categories.filter((c) => !c.archived || c.id === opp.category_id), teams: data.teams, people: data.people, categoryNames }}
        project={data.project}
        ticket={data.ticket}
        me={profile.id}
        isAdmin={profile.role === "admin"}
        nowMs={nowMs()}
        openClose={sp.close === "lost" ? "lost" : sp.close === "1"}
      />
      {quotes && <QuotesCard className="mt-5" quotes={quotes} newHref={data.rights.edit && open ? `/crm/quotes/new?opportunity=${opp.id}` : null} />}
    </>
  );
}
