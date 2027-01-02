import type { Metadata } from "next";
import { DataQualityTabs } from "@/components/crm/data-quality-tabs";
import { MergeCompare, MergeHistory, QualityQueue } from "@/components/crm/data-quality-view";
import { PageHeader } from "@/components/layout/page-header";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { loadCrmPeople, loadDataQuality, loadMergePair, loadMerges } from "@/lib/data/crm";
import { qualityByClient } from "@/lib/crm";
import { requireCrm } from "@/lib/modules";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Data quality · CRM" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** CRM managers and administrators: gaps to fix, possible duplicates to merge, and every merge (with Undo). */
export default async function DataQualityPage({ searchParams }: { searchParams: Promise<{ a?: string; b?: string; tab?: string }> }) {
  await requireCrm("manager");
  const sp = await searchParams;
  const supabase = await createClient();
  const comparing = sp.a && sp.b && UUID.test(sp.a) && UUID.test(sp.b) && sp.a !== sp.b;
  const [queue, merges, pair, people] = await Promise.all([loadDataQuality(supabase), loadMerges(supabase), comparing ? loadMergePair(supabase, sp.a!, sp.b!) : Promise.resolve(null), loadCrmPeople(supabase)]);
  const tab = sp.tab === "merges" ? "merges" : "queue";
  return (
    <>
      <PageHeader title="Data quality" description="Client by client: possible duplicates first, then missing contacts, owners and types — with what was found. Tick clients to set an owner or type at once." />
      {!queue.ok && (
        <Alert variant="destructive" className="mb-4">
          <AlertDescription>The queue couldn&apos;t be loaded. Refresh to try again.</AlertDescription>
        </Alert>
      )}
      <div className="grid max-w-4xl gap-5">
        {pair && <MergeCompare pair={[pair[0], pair[1]]} />}
        {comparing && !pair && (
          <Alert>
            <AlertDescription>One of those clients no longer exists, or was already merged.</AlertDescription>
          </Alert>
        )}
        <DataQualityTabs tab={tab} counts={{ queue: qualityByClient(queue.items).clients.length, merges: merges.filter((m) => !m.undone_at).length }} />
        {tab === "queue" ? <QualityQueue items={queue.items} people={people} /> : <MergeHistory merges={merges} />}
      </div>
    </>
  );
}
