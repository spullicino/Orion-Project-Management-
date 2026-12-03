import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DayEditor } from "@/components/attendance/day-editor";
import { DayRows } from "@/components/attendance/day-rows";
import { DatabaseUpdateNotice } from "@/components/database-update-notice";
import { PageHeader } from "@/components/layout/page-header";
import { dayRows, maltaDate, pairShifts } from "@/lib/attendance";
import { dayLabel } from "@/lib/calendar";
import { loadDays, loadOnLeave, loadPunches, loadTaPeople, loadTicketChoices } from "@/lib/data/attendance";
import { listProjects } from "@/lib/data/projects";
import { draftLines } from "@/lib/day-plan";
import { requireModule } from "@/lib/modules";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Day" };
const nowMs = () => Date.now();

export default async function PersonDayPage({ params }: { params: Promise<{ userId: string; day: string }> }) {
  const { userId, day } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(userId) || !/^\d{4}-\d{2}-\d{2}$/.test(day)) notFound();
  const { profile, level } = await requireModule("attendance", "viewer");
  const now = nowMs();
  if (day > maltaDate(now)) notFound();
  const supabase = await createClient();
  let people, punches, days, onLeave;
  try {
    [people, punches, days, onLeave] = await Promise.all([loadTaPeople(supabase), loadPunches(supabase, day, day, userId), loadDays(supabase, day, day, userId), loadOnLeave(supabase, day)]);
  } catch {
    return <DatabaseUpdateNotice isAdmin={profile.role === "admin"} />;
  }
  const person = people.find((p) => p.id === userId);
  if (!person) notFound();
  const [projects, tickets, visitTime] = await Promise.all([
    listProjects().catch(() => []),
    loadTicketChoices(supabase),
    // Job visits that day (Aftersales, database update 0048; nothing before it).
    supabase.rpc("as_visit_time", { p_user: userId, p_day: day }).then((r) => (r.error ? [] : (r.data ?? []))),
  ]);
  const hhmm = (iso: string) => new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Europe/Malta" }).format(new Date(iso));
  const suggestions = visitTime.map((v) => ({
    kind: "ticket" as const,
    project_id: null,
    ticket_id: v.ticket_id,
    label: null,
    start: hhmm(v.start_at),
    end: hhmm(v.end_at),
    break_min: v.pause_min,
    title: `${v.ref} visit ${v.visit_number} – ${v.subject}`,
  }));
  const ticketOptions = [
    ...tickets.map((t) => ({ id: t.id, label: `${t.ref} – ${t.subject}` })),
    ...visitTime.filter((v) => !tickets.some((t) => t.id === v.ticket_id)).map((v) => ({ id: v.ticket_id, label: `${v.ref} – ${v.subject}` })),
  ];
  const saved = days[0] ?? null;
  const shifts = pairShifts(punches, now).filter((s) => maltaDate((s.in ?? s.out)!.at) === day);
  const rows = dayRows(shifts).filter((r) => r.date === day);
  const leave = onLeave.find((l) => l.user_id === userId);
  const projectNames = Object.fromEntries(projects.map((p) => [p.id, p.name]));
  const approver = saved?.approved_by ? people.find((p) => p.id === saved.approved_by)?.name ?? "a manager" : null;

  return (
    <>
      <Link href={`/attendance/days?date=${day}`} className="mb-2 inline-flex h-11 items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> Daily hours
      </Link>
      <PageHeader
        title={`${person.name} · ${dayLabel(day)}`}
        description={saved?.approved_at ? `Approved by ${approver} on ${new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Malta" }).format(new Date(saved.approved_at))}` : "Not approved yet — drafted from the punches."}
      />
      <div className="grid max-w-3xl gap-5">
        <section>
          <h2 className="mb-2 text-base font-semibold">Punches</h2>
          <DayRows rows={rows} names={{ [userId]: person.name }} projectNames={projectNames} empty="No punches this day." canEdit={level === "manager"} />
        </section>
        <DayEditor
          key={JSON.stringify(saved)}
          userId={userId}
          day={day}
          initialStatus={saved?.status ?? (leave ? "absent" : "working")}
          initialLines={saved ? saved.lines : draftLines(punches, day, now)}
          initialNote={saved?.note ?? null}
          approved={saved?.approved_at ? { by: approver ?? "", at: saved.approved_at } : null}
          canEdit={level === "manager"}
          punchedMin={shifts.reduce((n, s) => n + (s.minutes ?? 0), 0)}
          projects={projects.filter((p) => p.status !== "archived" || saved?.lines.some((l) => l.project_id === p.id)).map((p) => ({ id: p.id, label: p.name }))}
          tickets={ticketOptions}
          suggestions={suggestions}
          onLeave={leave ? `${leave.type_name} (${leave.hours} h)` : null}
        />
      </div>
    </>
  );
}
