import { ChartNoAxesColumn, FileText } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { quotesReady } from "@/lib/data/quotes";
import type { Metadata } from "next";
import { SKIP_OFFLINE_META } from "@/lib/access/account";
import { CrmPlaceholder } from "@/components/crm/crm-placeholder";
import { PipelineView } from "@/components/crm/pipeline-view";
import { PageHeader } from "@/components/layout/page-header";
import { loadPipeline, pipelineReady } from "@/lib/data/opportunities";
import { requireCrm } from "@/lib/modules";
import { parseFilters } from "@/lib/opportunities";
import { createClient } from "@/lib/supabase/server";

const nowMs = () => Date.now();
export const metadata: Metadata = { title: "Pipeline · CRM" };

/** CRM → Pipeline: opportunities from lead to won (database update 0077), each visible only to who may see it. */
export default async function PipelinePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [{ profile, level }, sp] = await Promise.all([requireCrm(), searchParams]);
  if (!(await pipelineReady())) {
    return (
      <>
        <PageHeader title="Pipeline" description="Enquiries, surveys, quotes and negotiations — from lead to won." />
        <CrmPlaceholder
          icon={ChartNoAxesColumn}
          title="Coming next"
          body="Opportunities with stage, value excluding VAT, probability and expected close — and turning a won one into a client, site and project without typing it twice. It starts once database update 0077 is in."
          manager={level === "manager"}
        />
      </>
    );
  }
  const supabase = await createClient();
  const data = await loadPipeline(supabase);
  const filters = parseFilters(sp);
  const client = typeof sp.client === "string" && /^[0-9a-f-]{36}$/i.test(sp.client) ? sp.client : null;
  return (
    <>
      {/* Pricing: never saved on the device for offline use. */}
      <meta name={SKIP_OFFLINE_META.name} content={SKIP_OFFLINE_META.content} />
      <PageHeader
        title="Pipeline"
        description="Opportunities from lead to won. Values are excluding VAT, and only shown where you have a pricing grant."
        actions={
          (await quotesReady()) ? (
            <Button asChild variant="outline" className="h-11" data-pipeline-quotes>
              <Link href="/crm/quotes">
                <FileText className="size-4" aria-hidden /> Quotes
              </Link>
            </Button>
          ) : null
        }
      />
      <PipelineView
        opportunities={data.opportunities}
        pricing={data.pricing}
        customerNames={data.customerNames}
        lists={{ customers: data.customers, categories: data.categories, teams: data.teams, people: data.people }}
        filters={filters}
        view={sp.view === "list" ? "list" : "board"}
        me={profile.id}
        nowMs={nowMs()}
        canAdd={data.rights.add}
        canExport={data.rights.export}
        hasPricing={data.rights.pricing}
        openNew={sp.new === "1"}
        newClient={client}
      />
    </>
  );
}
