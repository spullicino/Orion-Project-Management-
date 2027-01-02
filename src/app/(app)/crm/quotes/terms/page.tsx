import type { Metadata } from "next";
import { QuoteTermsView } from "@/components/crm/quote-terms-view";
import { DatabaseUpdateNotice } from "@/components/database-update-notice";
import { PageHeader } from "@/components/layout/page-header";
import { loadTermsLibrary, quotesSendReady } from "@/lib/data/quotes";
import { requireCrm } from "@/lib/modules";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Quote terms · CRM" };

/** The quote terms library (25B): everyone with CRM reads it; CRM managers and administrators edit it. */
export default async function QuoteTermsPage() {
  const { profile, level } = await requireCrm();
  const header = <PageHeader title="Quote terms" description="Standard wording — terms, exclusions, assumptions, payment terms — to insert into any quote from its Terms tab." />;
  if (!(await quotesSendReady())) {
    return (
      <>
        {header}
        <DatabaseUpdateNotice isAdmin={profile.role === "admin"} />
      </>
    );
  }
  const canEdit = profile.role === "admin" || level === "manager";
  const entries = await loadTermsLibrary(await createClient(), { archived: canEdit });
  return (
    <>
      {header}
      <div className="max-w-3xl">
        <QuoteTermsView entries={entries} canEdit={canEdit} />
      </div>
    </>
  );
}
