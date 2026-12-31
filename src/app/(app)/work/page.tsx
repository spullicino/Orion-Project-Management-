import { ListChecks } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/layout/page-header";
import { FilterChips, PartialNotice } from "@/components/work/queue-parts";
import { WorkList } from "@/components/work/work-list";
import { Button } from "@/components/ui/button";
import { hasRole } from "@/lib/auth/roles";
import { requireActiveProfile } from "@/lib/auth/session";
import { loadMyWork } from "@/lib/data/work";
import { getModuleLevel } from "@/lib/modules";
import { createClient } from "@/lib/supabase/server";
import { overdueCount, pickScope, WORK_SCOPES } from "@/lib/work";

export const metadata: Metadata = { title: "My Work" };
const now = () => Date.now();

/** My Work: everything I own or am assigned, across projects, Aftersales, materials and approvals. */
export default async function MyWorkPage({ searchParams }: { searchParams: Promise<{ scope?: string }> }) {
  const [sp, profile, supabase] = await Promise.all([searchParams, requireActiveProfile(), createClient()]);
  const manager = hasRole(profile.role, "manager");
  const scope = pickScope(sp.scope, manager);
  const [aftersales, attendance] = await Promise.all([getModuleLevel(profile, "aftersales"), getModuleLevel(profile, "attendance")]);
  const nowMs = now();
  const work = await loadMyWork(supabase, profile, { aftersales, attendance }, nowMs, scope);
  const scopes = WORK_SCOPES.filter((s) => !s.managerOnly || manager);
  const overdue = overdueCount(work.items, work.today);
  return (
    <>
      <PageHeader
        title="My Work"
        description={scope === "mine" ? "Everything you own or are assigned — tasks, tickets, visits, maintenance, material requests and approvals." : scope === "crew" ? "Open work of the people on your projects and in the modules you manage." : "Every open piece of work you're allowed to see."}
        actions={
          <Button asChild variant="ghost">
            <Link href="/my-tasks">
              <ListChecks aria-hidden /> My Tasks
            </Link>
          </Button>
        }
      />
      <FilterChips label="Whose work" current={scope} items={scopes.map((s) => ({ key: s.key, label: s.label, href: s.key === "mine" ? "/work" : `/work?scope=${s.key}` }))} />
      <p className="mb-4 text-sm text-muted-foreground" data-work-summary data-total={work.items.length} data-overdue={overdue}>
        {work.items.length} open{overdue ? <> · <b className="text-destructive">{overdue} overdue</b></> : null}
      </p>
      <PartialNotice failed={work.failed} />
      <WorkList items={work.items} today={work.today} nowMs={nowMs} showOwner={scope !== "mine"} />
    </>
  );
}
