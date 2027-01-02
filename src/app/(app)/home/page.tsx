import { ArrowRight, UserPen } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { CrmHub } from "@/components/today/crm-hub";
import { loadCrmHub } from "@/lib/data/crm-hub";
import { PunchPanel } from "@/components/attendance/punch-panel";
import { PageHeader } from "@/components/layout/page-header";
import { WaitingHome } from "@/components/home/waiting-home";
import { FreshToday } from "@/components/today/fresh-today";
import { MyDayView } from "@/components/today/my-day";
import { CompanyDayView, CrewDayView } from "@/components/today/team-day";
import { ViewSwitch } from "@/components/today/today-parts";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { WhatsNewButton } from "@/components/whats-new";
import { hasRole, ROLE_LABEL } from "@/lib/auth/roles";
import { getSessionState, requireActiveProfile } from "@/lib/auth/session";
import { myLastPunch } from "@/lib/data/attendance";
import { loadMyDay, loadTeamDay } from "@/lib/data/today";
import { getModuleLevel } from "@/lib/modules";
import type { WaitingComment } from "@/lib/nudges";
import { createClient } from "@/lib/supabase/server";
import { maltaGreeting, pickView, todayViews } from "@/lib/today";
import { whatsNewFor } from "@/lib/whats-new";

const now = () => Date.now();

export const metadata: Metadata = { title: "Today" };


/**
 * Today — the one home screen (Home and Team overview merged). Technicians see their own day;
 * managers open on their crew and administrators on the company, each able to switch to "My day".
 */
export default async function TodayPage({ searchParams }: { searchParams: Promise<{ denied?: string; view?: string }> }) {
  const [sp, profile, supabase] = await Promise.all([searchParams, requireActiveProfile(), createClient()]);
  const nowMs = now();
  const views = todayViews(profile.role);
  const view = pickView(profile.role, sp.view);
  const [aftersales, attendance, crm, { data: authUser }, session] = await Promise.all([
    getModuleLevel(profile, "aftersales"),
    getModuleLevel(profile, "attendance"),
    getModuleLevel(profile, "crm"),
    supabase.auth.getUser(),
    getSessionState(),
  ]);
  const access = { aftersales, attendance, crm };
  const hub = await loadCrmHub(supabase, profile.id, crm, nowMs).catch(() => []);
  const noticeSeen = !!authUser.user?.user_metadata?.attendance_notice_at;

  let body: React.ReactNode;
  if (view === "mine") {
    const [day, waitingRes] = await Promise.all([loadMyDay(supabase, profile, access, nowMs), supabase.rpc("my_waiting_comments")]);
    // Comments of mine nobody has answered (database update 0060; before it this errors and is ignored).
    const waiting = waitingRes.error ? [] : ((waitingRes.data ?? []) as unknown as WaitingComment[]);
    body = (
      <MyDayView
        day={day}
        userId={profile.id}
        nowMs={nowMs}
        noticeSeen={noticeSeen}
        attendance={!!attendance}
        aftersales={!!aftersales}
        extra={waiting.length ? <WaitingHome items={waiting} nowMs={nowMs} /> : null}
      />
    );
  } else {
    const [day, lastPunch] = await Promise.all([
      loadTeamDay(supabase, profile, access, nowMs, view === "company"),
      attendance ? myLastPunch(supabase, profile.id).catch(() => null) : Promise.resolve(null),
    ]);
    body = (
      <>
        {/* My own punch stays one tap away on the team views too. */}
        {attendance && (
          <Card className="mb-6">
            <CardContent className="p-3 md:px-4">
              <PunchPanel strip userId={profile.id} last={lastPunch} nowMs={nowMs} noticeSeen={noticeSeen} />
            </CardContent>
          </Card>
        )}
        {view === "company" ? <CompanyDayView day={day} nowMs={nowMs} /> : <CrewDayView day={day} />}
      </>
    );
  }

  return (
    <>
      <PageHeader
        title={profile.first_name.trim() ? `${maltaGreeting(nowMs)}, ${profile.first_name.trim()}` : maltaGreeting(nowMs)}
        description={
          <span className="inline-flex items-center gap-2">
            You are signed in as <Badge>{ROLE_LABEL[profile.role]}</Badge>
          </span>
        }
        actions={<WhatsNewButton entries={whatsNewFor(profile.role, hasRole)} seen={session.whatsNewSeen ?? null} />}
      />

      {!profile.first_name.trim() && (
        <Link href="/profile" className="mb-4 block rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <Alert variant="info" className="flex items-center gap-3 [&>svg]:static [&>svg~*]:pl-0">
            <UserPen className="text-primary" aria-hidden />
            <AlertDescription className="flex-1">
              <span className="font-medium">Add your name</span> so colleagues recognise you on tasks, chats and daily updates.
            </AlertDescription>
            <ArrowRight className="size-4" aria-hidden />
          </Alert>
        </Link>
      )}

      {sp.denied && (
        <Alert variant="destructive" className="mb-4">
          <AlertDescription>You don&apos;t have access to that page.</AlertDescription>
        </Alert>
      )}

      <ViewSwitch views={views} current={view} />
      {/* CRM next actions (24E): tenders to decide, follow-ups due, opportunities to chase, clients with no owner. */}
      <CrmHub tiles={hub} nowMs={nowMs} />
      <FreshToday renderedAt={nowMs}>{body}</FreshToday>
    </>
  );
}
