import type { Metadata } from "next";
import { cookies } from "next/headers";
import { ScheduleView, type MaintDue } from "@/components/aftersales/schedule-view";
import { maintenanceReturn } from "@/lib/aftersales-model";
import { hasRole } from "@/lib/auth/roles";
import { requireActiveProfile } from "@/lib/auth/session";
import { loadLookups } from "@/lib/data/aftersales";
import { BOARD_COOKIE, BOARD_TYPES, boardRange, isBoardView, type BoardKind, type BoardView, type TaskLite, type TicketNeed } from "@/lib/dispatch";
import { loadMaintList } from "@/lib/data/maintenance";
import { loadBookTargets, loadBookings, loadScheduleLeave } from "@/lib/data/schedule";
import { occurrences } from "@/lib/maintenance";
import { getModuleLevel } from "@/lib/modules";
import { viewRange } from "@/lib/schedule";
import { createClient } from "@/lib/supabase/server";
import type { AsPerson, BookTarget, Booking } from "@/types/aftersales";
import type { GeneralTask } from "@/types/general-tasks";

export const metadata: Metadata = { title: "Schedule" };
const maltaToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Malta" }).format(new Date());
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type TaskRow = { id: string; title: string; due_date: string; project_id: string; projects: { name: string } | null; task_assignees: { user_id: string }[]; status_labels: { is_done: boolean } | null };

/**
 * The Schedule (📅 in the top bar) — the dispatch board: booked visits, maintenance due, dated tasks and
 * who is off, merged in time order. Phones open on Today & tomorrow; computers on the 7-day Week. The last
 * view and filters are remembered on this device (a cookie) when the address doesn't say.
 */
export default async function SchedulePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const profile = await requireActiveProfile();
  const level = await getModuleLevel(profile, "aftersales");
  const sp = await searchParams;
  const today = maltaToday();
  // The address wins; otherwise what was used last on this device; otherwise by screen (phones: Today & tomorrow).
  const saved = new URLSearchParams((await cookies()).get(BOARD_COOKIE)?.value ?? "");
  const pick = (k: string) => sp[k] ?? (sp.view || sp.who ? undefined : saved.get(k) ?? undefined);
  const asked = pick("view");
  const view: BoardView | null = isBoardView(asked) ? asked : null; // null: by screen
  const project = pick("project") && UUID.test(pick("project")!) ? pick("project")! : "";
  const type = BOARD_TYPES.some((t) => t.value === pick("type")) ? (pick("type") as BoardKind) : "";
  const date = sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) && !Number.isNaN(Date.parse(sp.date)) ? sp.date : today;
  // Managers and administrators open on everyone's; others on their own.
  const seesAll = profile.role === "admin" || profile.role === "manager" || level === "manager";
  const w = pick("who");
  const who = w === "all" || w === "me" || (w && UUID.test(w)) ? w : seesAll ? "all" : "me";
  // By screen: load the week and today & tomorrow (the phone layout), whichever shows.
  const range = view ? boardRange(view, date, today) : { from: [viewRange("week", date).from, today].sort()[0], to: [viewRange("week", date).to, boardRange("next", date, today).to].sort()[1] };
  const { from, to } = range;
  const supabase = await createClient();

  const leave = await loadScheduleLeave(supabase, from, to);
  let bookings: Booking[] = [];
  let people: AsPerson[] = [];
  let bookable: string[] = [];
  let targets: BookTarget[] = [];
  let due: MaintDue[] = [];
  let undated: MaintDue[] = [];
  let needsUpdate = false;
  let tickets: TicketNeed[] = [];
  let siteProjects: Record<string, string> = {};
  const canWork = !!level && hasRole(profile.role, "technician");

  if (level) {
    const lookups = await loadLookups(supabase);
    people = lookups.people;
    bookable = lookups.people.map((p) => p.id); // the Aftersales team: who can go on visits
    siteProjects = Object.fromEntries(lookups.sites.filter((x) => x.project_id).map((x) => [x.id, x.project_id!]));
    const [loaded, plans] = await Promise.all([loadBookings(supabase, from, to, lookups), loadMaintList(supabase)]);
    needsUpdate = !loaded;
    bookings = loaded ?? [];
    if (canWork && loaded) targets = await loadBookTargets(supabase, lookups, plans);
    // Needs a slot: open tickets (not maintenance jobs) with no visit date and no visit booked in view.
    if (canWork && loaded) {
      const maintTickets = new Set((plans ?? []).map((p) => p.open_ticket?.id).filter(Boolean));
      const { data } = await supabase
        .from("as_tickets")
        .select("id, number, subject, customer_id, assigned_to, visit_at")
        .in("status", ["new", "assigned", "in_progress", "waiting"])
        .is("visit_at", null)
        .order("number", { ascending: false })
        .limit(200);
      tickets = (data ?? [])
        .filter((t) => !maintTickets.has(t.id))
        .map((t) => ({ id: t.id, number: t.number, subject: t.subject, customer: lookups.customers.find((c) => c.id === t.customer_id)?.name ?? null, assigned_to: t.assigned_to }));
    }
    const visitPlans = (plans ?? []).filter((p) => p.status === "active" && p.kind !== "renewal");
    const item = (p: (typeof visitPlans)[number], day: string): MaintDue => ({
      key: `p:${p.id}`,
      plan_id: p.id,
      ticket_id: p.open_ticket?.id ?? null,
      day,
      title: p.title,
      kind: p.kind,
      customer: p.customer.name,
      site: p.site?.name ?? null,
      assigned_to: p.assigned_to,
      project_id: p.site ? (lookups.sites.find((x) => x.id === p.site!.id)?.project_id ?? null) : null,
    });
    due = visitPlans
      .filter((p) => p.due)
      .flatMap((p) => {
        const dates = new Set(occurrences(p, from, to));
        if (p.due !== p.next_due && p.due! >= from && p.due! <= to) dates.add(p.due!);
        return [...dates].map((d) => item(p, d));
      });
    undated = visitPlans.filter((p) => !p.due).map((p) => item(p, ""));
  }
  // Dated tasks in view that aren't done — project tasks and general tasks (what each person may see).
  const [projectTasks, general] = await Promise.all([
    supabase
      .from("tasks")
      .select("id, title, due_date, project_id, projects!inner(name, is_template, status), task_assignees(user_id), status_labels(is_done)")
      .is("completed_at", null)
      .gte("due_date", from)
      .lte("due_date", to)
      .eq("projects.is_template", false)
      .in("projects.status", ["active", "on_hold"])
      .limit(500)
      .then((r) => (r.error ? [] : (r.data as unknown as TaskRow[]))),
    supabase.rpc("get_general_tasks", { p_all: seesAll }).then((r) => (r.error ? [] : ((r.data ?? []) as unknown as GeneralTask[]))),
  ]);
  const tasks: TaskLite[] = [
    ...projectTasks
      .filter((t) => !t.status_labels?.is_done)
      .map((t) => ({ id: t.id, title: t.title, due: t.due_date, projectId: t.project_id, project: t.projects?.name ?? null, people: t.task_assignees.map((a) => a.user_id), href: `/projects/${t.project_id}/board?task=${t.id}` })),
    ...general
      .filter((t) => !t.completed_at && t.due_date && t.due_date >= from && t.due_date <= to)
      .map((t) => ({ id: `g${t.id}`, title: t.title, due: t.due_date!, projectId: null, project: t.client?.name ?? null, people: t.assignees.map((a) => a.id), href: `/my-tasks?general=${t.id}` })),
  ];
  const projects = [...new Map(projectTasks.map((t) => [t.project_id, t.projects?.name ?? "Project"])).entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  if (project && !projects.some((p) => p.id === project)) projects.push({ id: project, name: "This project" });

  // People who are off this period also go in the "whose schedule" list.
  for (const l of leave) if (l.name && !people.some((p) => p.id === l.user_id)) people = [...people, { id: l.user_id, name: l.name, level: "agent" }];
  people = [...people].sort((a, b) => a.name.localeCompare(b.name));

  return (
    <ScheduleView
      view={view}
      project={project}
      type={type}
      tasks={tasks}
      tickets={tickets}
      projects={projects}
      siteProjects={siteProjects}
      bookable={bookable}
      canAssignTasks={hasRole(profile.role, "manager")}
      date={date}
      today={today}
      who={who}
      meId={profile.id}
      canWork={canWork && !needsUpdate}
      aftersales={!!level}
      notice={needsUpdate ? "Booked visits need database update 0066 — an administrator runs it once in Supabase → SQL Editor." : null}
      bookings={bookings}
      leave={leave}
      due={due}
      undated={undated}
      people={people}
      targets={targets}
      focus={sp.booking && UUID.test(sp.booking) ? sp.booking : null}
      openBook={sp.book === "1"}
      bookPlan={sp.plan && UUID.test(sp.plan) ? sp.plan : null}
      returnTo={maintenanceReturn(sp.back)}
    />
  );
}
