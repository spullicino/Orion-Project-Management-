import { FileText } from "lucide-react";
import type { Metadata } from "next";
import { CrmPlaceholder } from "@/components/crm/crm-placeholder";
import { QuotesList } from "@/components/crm/quotes-list";
import { PageHeader } from "@/components/layout/page-header";
import { SKIP_OFFLINE_META } from "@/lib/access/account";
import { canEditCrm } from "@/lib/crm";
import { loadQuotes, quotesReady } from "@/lib/data/quotes";
import { requireCrm } from "@/lib/modules";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Quotes · CRM" };

/** CRM → Quotes: every quote this person may see (the database decides), with totals only for pricing grants. */
export default async function QuotesPage() {
  const { profile, level } = await requireCrm();
  if (!(await quotesReady())) {
    return (
      <>
        <PageHeader title="Quotes" description="Quotes for your opportunities." />
        <CrmPlaceholder
          icon={FileText}
          title="Comes with database update 0080"
          body="Once an administrator runs it, quotes are made from an opportunity or a client, with customer prices only for people with pricing access and costs only for people with cost access."
          manager={level === "manager"}
        />
      </>
    );
  }
  const supabase = await createClient();
  const quotes = await loadQuotes(supabase);
  return (
    <>
      {/* Prices: never saved on the device for offline use. */}
      <meta name={SKIP_OFFLINE_META.name} content={SKIP_OFFLINE_META.content} />
      <QuotesList quotes={quotes} me={profile.id} canAdd={canEditCrm(level)} />
    </>
  );
}
