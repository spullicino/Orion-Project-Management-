import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { CompanyView } from "@/components/admin/company-view";
import { DatabaseUpdateNotice } from "@/components/database-update-notice";
import { PageHeader } from "@/components/layout/page-header";
import { requireRole } from "@/lib/auth/session";
import { loadCompanySettings } from "@/lib/data/quotes";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { fullName } from "@/lib/utils";

export const metadata: Metadata = { title: "Company & PDF" };

/** Administrators: the company details on every quote PDF, the logo, defaults, and the switch that allows sending. */
export default async function CompanyPage() {
  await requireRole("admin");
  const supabase = await createClient();
  const settings = await loadCompanySettings(supabase);
  const header = (
    <>
      <Link href="/admin" className="mb-2 inline-flex h-11 items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> Admin
      </Link>
      <PageHeader title="Company & PDF" description="The details printed on every quote, the logo and bank details, and whether quotes may be sent to clients." />
    </>
  );
  if (!settings) {
    return (
      <>
        {header}
        <DatabaseUpdateNotice isAdmin />
      </>
    );
  }
  const ids = [settings.details_confirmed_by, settings.vat_signed_off_by].filter((x): x is string => !!x);
  const [people, vat] = await Promise.all([
    ids.length ? supabase.from("profiles").select("*").in("id", ids) : Promise.resolve({ data: [] }),
    supabase.from("vat_rates").select("code, label, rate").eq("active", true).order("position"),
  ]);
  let logoUrl: string | null = null;
  if (settings.logo_path) {
    // Administrator checked above: sign the private logo for the preview.
    const { data } = await createAdminClient().storage.from("quotes").createSignedUrl(settings.logo_path, 600);
    logoUrl = data?.signedUrl ?? null;
  }
  return (
    <>
      {header}
      <CompanyView
        settings={settings}
        logoUrl={logoUrl}
        peopleNames={Object.fromEntries((people.data ?? []).map((p) => [p.id, fullName(p)]))}
        vatRates={((vat.data ?? []) as { code: string; label: string; rate: unknown }[]).map((r) => ({ ...r, rate: Number(r.rate) }))}
      />
    </>
  );
}
