import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { AccessTabs, ExpiringTab, PeopleTab, RequestsTab, TeamsTab, type AccessTab } from "@/components/access/access-admin";
import { DatabaseUpdateNotice } from "@/components/database-update-notice";
import { PageHeader } from "@/components/layout/page-header";
import { requireRole } from "@/lib/auth/session";
import { loadAccessAdmin } from "@/lib/data/access";

export const metadata: Metadata = { title: "Access rights" };

const TABS: AccessTab[] = ["people", "teams", "requests", "expiring"];

/** Administrators: who can see which tenders and pricing (database update 0075). */
export default async function AccessRightsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  await requireRole("admin");
  const { tab: raw } = await searchParams;
  const tab = TABS.includes(raw as AccessTab) ? (raw as AccessTab) : "people";
  const res = await loadAccessAdmin();
  return (
    <>
      <Link href="/admin" className="mb-2 inline-flex h-11 items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> Admin
      </Link>
      <PageHeader title="Access rights" description="Who can see which tenders and pricing. Only administrators give, change or take away access; every change is in the audit log." />
      {!res.ok ? (
        res.missing ? (
          <div data-access-needs-update>
            <DatabaseUpdateNotice isAdmin />
            <p className="mt-3 text-center text-sm text-muted-foreground">Needs database update 0075 (access rights).</p>
          </div>
        ) : (
          <p className="rounded-xl border bg-card p-6 text-destructive">{res.error}</p>
        )
      ) : (
        <>
          <AccessTabs tab={tab} pending={res.data.requests.filter((r) => r.status === "pending").length} />
          {tab === "people" && <PeopleTab data={res.data} />}
          {tab === "teams" && <TeamsTab data={res.data} />}
          {tab === "requests" && <RequestsTab data={res.data} />}
          {tab === "expiring" && <ExpiringTab data={res.data} />}
        </>
      )}
    </>
  );
}
