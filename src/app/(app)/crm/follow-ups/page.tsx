import type { Metadata } from "next";
import { FollowUpsView } from "@/components/crm/follow-ups-view";
import { PageHeader } from "@/components/layout/page-header";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { cookies } from "next/headers";
import { defaultFollowUpScope, FOLLOW_UP_SCOPE_COOKIE } from "@/lib/crm";
import { loadFollowUps } from "@/lib/data/crm";
import { requireCrm } from "@/lib/modules";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Follow-ups · CRM" };
const nowMs = () => Date.now();

/** CRM → Follow-ups: open follow-ups by due date. Mine · Assigned by me · Everyone's (all CRM users can read them). */
export default async function FollowUpsPage({ searchParams }: { searchParams: Promise<{ scope?: string; new?: string; when?: string; q?: string }> }) {
  const [{ profile, level }, sp] = await Promise.all([requireCrm(), searchParams]);
  const scope = defaultFollowUpScope(sp.scope, (await cookies()).get(FOLLOW_UP_SCOPE_COOKIE)?.value, level === "manager");
  const supabase = await createClient();
  const [data, { data: clients }] = await Promise.all([
    loadFollowUps(supabase, profile.id, scope),
    supabase.from("as_customers").select("id, name").is("merged_into_id", null).neq("status", "archived").order("name").limit(5000),
  ]);
  return (
    <>
      <PageHeader title="Follow-ups" description="Calls, emails and visits to make for clients, by due date (Malta time). They're also on Today and My Work." />
      {!data.ok && (
        <Alert variant="destructive" className="mb-4">
          <AlertDescription>Follow-ups couldn&apos;t be loaded. Refresh to try again.</AlertDescription>
        </Alert>
      )}
      <FollowUpsView items={data.items} scope={scope} nowMs={nowMs()} canEdit={level !== "viewer"} clients={clients ?? []} openNew={sp.new === "1"} initialWhen={sp.when} initialQ={sp.q} />
    </>
  );
}
