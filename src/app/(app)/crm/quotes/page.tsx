import { FileText } from "lucide-react";
import type { Metadata } from "next";
import { CrmPlaceholder } from "@/components/crm/crm-placeholder";
import { PageHeader } from "@/components/layout/page-header";
import { requireCrm } from "@/lib/modules";

export const metadata: Metadata = { title: "Quotes · CRM" };

/** CRM → Quotes: a placeholder. */
export default async function QuotesPage() {
  const { level } = await requireCrm();
  return (
    <>
      <PageHeader title="Quotes" description="Quotes for your opportunities." />
      <CrmPlaceholder icon={FileText} title="Coming later" body="Quotes will be made from an opportunity, with prices only the people given pricing access can see." manager={level === "manager"} />
    </>
  );
}
