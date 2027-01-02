import { ListChecks } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { CrmHub } from "@/components/today/crm-hub";
import { loadCrmHub } from "@/lib/data/crm-hub";
import { PageHeader } from "@/components/layout/page-header";
import { FilterChips, PartialNotice } from "@/components/work/queue-parts";
import { WorkList } from "@/components/work/work-list";
import { Button } from "@/components/ui/button";
import { hasRole } from "@/lib/auth/roles";
import { requireActiveProfile } from "@/lib/auth/session";
import { loadMyWork } from "@/lib/data/work";
import { getModuleLevel } from "@/lib/modules";
import { createClient } from "@/lib/supabase/server";
import { overdueCount, pickScope, SCOPE_TEXT, WORK_SCOPES } from "@/lib/work";

export const metadata: Metadata = { title: "My Work" };

const now = () => Date.now();

/** My Work: everything I own or am assigned, across projects, Aftersales, materials and approvals. */
export default async function MyWorkPage({ searchParams }: { searchParams: Promise<{ scope?: string }> }) {
  const [sp, profile, supabase] = await Promise.all([searchParams, requireActiveProfile(), createClient()]);
  const manager = hasRole(profile.role, "manager");
  const scope = pickScope(sp.scope, manager);
  const [aftersales, attendance, crm] = await Promise.all([getModuleLevel(profile, "aftersales"), getModuleLevel(profile, "attendance"), getModuleLevel(profile, "crm")]);
  const nowMs = now();
  const [work, hub] = await Promise.all([loadMyWork(supabase, profile, { aftersales, attendance, crm }, nowMs, scope), loadCrmHub(supabase, profile.id, crm, nowMs).catch(() => [])]);
  const scopes = WORK_SCOPES.filter((s) => !s.managerOnly || manager);
  const overdue = overdueCount(work.items, work.today);
  const nobody = work.items.filter((i) => !i.owner && !i.owners?.length).length;
  return (
    <>
      <PageHeader
        title="My Work"
        description={SCOPE_TEXT[scope]}
        actions={
          <>
            {/* One tap to a saved view of My Tasks (where tasks are edited). */}
            <Button asChild variant="outline" data-my-tasks-today>
              <Link href="/my-tasks?view=today">Tasks due today</Link>
            </Button>
            <Button asChild variant="outline" data-my-tasks-link>
              <Link href="/my-tasks">
                <ListChecks aria-hidden /> Edit tasks in My Tasks
              </Link>
            </Button>
          </>
        }
      />
      <FilterChips label="Whose work" current={scope} items={scopes.map((s) => ({ key: s.key, label: s.label, href: s.key === "mine" ? "/work" : `/work?scope=${s.key}` }))} />
      <p className="mb-4 text-sm text-muted-foreground" data-work-summary data-total={work.items.length} data-overdue={overdue}>
        {work.items.length} open{overdue ? <> · <b className="text-destructive">{overdue} overdue</b></> : null}
        {nobody ? <> · {nobody} with nobody assigned</> : null}
      </p>
      <PartialNotice failed={work.failed} />
      {scope === "mine" && <CrmHub tiles={hub} nowMs={nowMs} />}
      <WorkList items={work.items} today={work.today} nowMs={nowMs} showOwner={scope !== "mine"} />
    </>
  );
}
