import { NotebookPen, Users } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { DatabaseUpdateNotice } from "@/components/database-update-notice";
import { DailyUpdateForm, type TicketChoice } from "@/components/diary/daily-update-form";
import { DiaryDays } from "@/components/diary/diary-card";
import { OutboxPanel } from "@/components/diary/outbox-provider";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { can, hasRole } from "@/lib/auth/roles";
import { requireActiveProfile } from "@/lib/auth/session";
import { DatabaseUpdateNeeded } from "@/lib/data/db-errors";
import { OPEN_STATUSES, ticketRef } from "@/lib/aftersales";
import { getDailyFeed, getPostableProjects } from "@/lib/data/diary";
import { getModuleLevel } from "@/lib/modules";
import { getActiveProducts } from "@/lib/data/products";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Daily Update" };

export default async function DailyUpdatePage({ searchParams }: { searchParams: Promise<{ project?: string; photo?: string }> }) {
  const [{ project, photo }, me] = await Promise.all([searchParams, requireActiveProfile()]);
  const isManager = hasRole(me.role, "manager");
  const teamLink = isManager && (
    <Button asChild variant="outline">
      <Link href="/daily-update/team">
        <Users aria-hidden /> Team daily updates & reports
      </Link>
    </Button>
  );

  if (!can.postDailyUpdate(me.role)) {
    return (
      <>
        <PageHeader title="Daily Update" />
        <Card>
          <CardContent className="py-10 text-center text-muted-foreground">
            Your role can read daily updates (open a project and go to its Diary tab) but can&apos;t post them.
          </CardContent>
        </Card>
      </>
    );
  }

  let projects, recent, tickets: TicketChoice[], products;
  try {
    [projects, recent, tickets, products] = await Promise.all([getPostableProjects(), getDailyFeed({ author: me.id, limit: 5 }), openTickets(me), getActiveProducts().catch(() => [])]);
  } catch (e) {
    if (e instanceof DatabaseUpdateNeeded) return <><PageHeader title="Daily Update" /><DatabaseUpdateNotice isAdmin={me.role === "admin"} /></>;
    throw e;
  }

  const chosen = projects.some((p) => p.id === project) ? project : null;
  const diaryLink = chosen && (
    <Button asChild variant="outline">
      <Link href={`/projects/${chosen}/diary`}>
        <NotebookPen aria-hidden /> Open the Diary
      </Link>
    </Button>
  );
  return (
    <>
      <PageHeader
        title="Daily Update"
        description="Post what you did today — work done, issues, materials needed and photos. Past updates are in each project's Diary."
        actions={teamLink || diaryLink ? <>{diaryLink}{teamLink}</> : undefined}
      />
      <OutboxPanel />
      <Card className="mb-8">
        <CardContent className="p-5 md:p-6">
          <DailyUpdateForm projects={projects} initialProject={chosen} tickets={tickets} products={products} photoFirst={photo === "1"} />
        </CardContent>
      </Card>
      {recent.length > 0 && (
        <>
          <h2 className="mb-3 text-lg font-semibold">Your recent updates</h2>
          <p className="-mt-2 mb-3 text-sm text-muted-foreground">Everyone&apos;s updates for a project are in its Diary.</p>
          <DiaryDays updates={recent} me={{ id: me.id, isManager }} showProject />
        </>
      )}
    </>
  );
}

/** Open Aftersales tickets a call-out can be linked to — only for people with Aftersales. */
async function openTickets(me: Parameters<typeof getModuleLevel>[0]): Promise<TicketChoice[]> {
  if (!(await getModuleLevel(me, "aftersales"))) return [];
  const supabase = await createClient();
  const { data } = await supabase.from("as_tickets").select("id, number, subject, assigned_to").in("status", OPEN_STATUSES).order("number", { ascending: false }).limit(200);
  // Mine first, then the rest (newest first).
  return (data ?? [])
    .sort((a, b) => Number(b.assigned_to === me.id) - Number(a.assigned_to === me.id))
    .map((t) => ({ id: t.id, ref: ticketRef(t.number), subject: t.subject }));
}
