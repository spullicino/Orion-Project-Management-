import { ChartNoAxesColumn } from "lucide-react";
import type { Metadata } from "next";
import { CrmPlaceholder } from "@/components/crm/crm-placeholder";
import { PageHeader } from "@/components/layout/page-header";
import { requireCrm } from "@/lib/modules";

export const metadata: Metadata = { title: "Pipeline · CRM" };

/** CRM → Pipeline: opportunities from enquiry to won come in the next step (database update 0077). */
export default async function PipelinePage() {
  const { level } = await requireCrm();
  return (
    <>
      <PageHeader title="Pipeline" description="Enquiries, surveys, quotes and negotiations — from lead to won." />
      <CrmPlaceholder
        icon={ChartNoAxesColumn}
        title="Coming next"
        body="Opportunities with stage, value excluding VAT, probability and expected close — and turning a won one into a client, site and project without typing it twice. Until then, keep notes and follow-ups on the client's page."
        manager={level === "manager"}
      />
    </>
  );
}
