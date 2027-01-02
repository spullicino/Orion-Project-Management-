import type { Metadata } from "next";
import { PageHeader } from "@/components/layout/page-header";
import { TenderInbox } from "@/components/tenders/tender-inbox";
import { TendersPlaceholder } from "@/components/tenders/tenders-placeholder";
import { isStaff, SKIP_OFFLINE_META } from "@/lib/access/account";
import { requireAccount } from "@/lib/auth/session";
import { loadInbox, tendersReady, workflowReady } from "@/lib/data/tenders";
import { createClient } from "@/lib/supabase/server";
import { parseInboxFilters } from "@/lib/tenders";

export const metadata: Metadata = { title: "Tenders" };
const nowMs = () => Date.now();

/**
 * Tender Inbox (database update 0078; before it, the placeholder). Everyone approved can open it — it's the
 * home page of tender-only and external accounts — and sees only the tenders the database lets them see.
 * Never saved on the device for offline use.
 */
export default async function TendersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [me, sp] = await Promise.all([requireAccount(), searchParams]);
  if (!(await tendersReady())) return <TendersPlaceholder />;
  const supabase = await createClient();
  const [data, v79] = await Promise.all([loadInbox(supabase), workflowReady()]);
  const staff = isStaff(me);
  return (
    <>
      <meta name={SKIP_OFFLINE_META.name} content={SKIP_OFFLINE_META.content} />
      <PageHeader
        title="Tenders"
        description={staff ? "Tenders Scott brought in from e-PPS (and any added by hand): accept, reject or watch them." : "The tenders you work on with Orion."}
      />
      <TenderInbox
        tenders={data.tenders}
        openTasks={data.openTasks}
        peopleOn={data.peopleOn}
        names={data.names}
        teams={data.teams}
        categories={data.categories}
        waiting={data.waiting}
        filters={parseInboxFilters(sp)}
        me={me.id}
        canCreate={data.rights.create}
        canExport={v79 && !!data.rights.export}
        isAdmin={v79 && me.role === "admin"}
        staff={staff}
        nowMs={nowMs()}
        openNew={sp.new === "1" && !!data.rights.create}
      />
    </>
  );
}
