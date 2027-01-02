import "server-only";
import { addDays, todayISO } from "@/lib/board";
import { hasRole, can } from "@/lib/auth/roles";
import { loadLookups } from "@/lib/data/aftersales";
import { loadLastPunches, loadOnLeave, loadPunchFixes, loadTaPeople, myLastPunch } from "@/lib/data/attendance";
import { getDailyStatus } from "@/lib/data/diary";
import { loadMaintList } from "@/lib/data/maintenance";
import { getMaterialRequests } from "@/lib/data/materials";
import { getMyTasks, listProjects } from "@/lib/data/projects";
import { loadBookings } from "@/lib/data/schedule";
import { levelAtLeast, type ModuleLevel } from "@/lib/modules";
import type { createClient } from "@/lib/supabase/server";
import { planGroup } from "@/lib/maintenance";
import { dailyUpdateDueAt, maltaTimeMs } from "@/lib/work";
import { crewState, dailyUpdateProject, findClashes, isUnscheduled, needsAttention, nobodyBooked, notPosted, orderToday, ticketBuckets, type TodayItem } from "@/lib/today";
import { OPEN_STATUSES } from "@/types/materials";
import type { GeneralTask } from "@/types/general-tasks";
import type { MaterialListItem } from "@/types/materials";
import type { Profile } from "@/types/database";

type Db = Awaited<ReturnType<typeof createClient>>;
type Access = { aftersales: ModuleLevel | null; attendance: ModuleLevel | null; /** CRM (database update 0076): my follow-ups due today. */ crm?: ModuleLevel | null };
/** A part that can't be loaded (no access, or a database update not run yet) is left out, never breaks Today. */
const soft = <T,>(p: PromiseLike<T>, fallback: T): Promise<T> => Promise.resolve(p).then((v) => v, () => fallback);

const OPEN_TICKETS = ["new", "assigned", "in_progress", "waiting"] as const;

// ---------------------------------------------------------------------------
// My day (everyone)
// ---------------------------------------------------------------------------
export async function loadMyDay(supabase: Db, profile: Pick<Profile, "id" | "role">, access: Access, nowMs: number) {
  const today = todayISO(new Date(nowMs));
  const me = profile.id;

  const [lastPunch, tasks, general, update, tickets, followUps, nextActions, tenderWork] = await Promise.all([
    access.attendance ? soft(myLastPunch(supabase, me), null) : Promise.resolve(null),
    soft(getMyTasks(), []),
    soft(
      supabase.rpc("get_general_tasks", { p_all: false }).then((r) => (r.error ? [] : ((r.data ?? []) as unknown as GeneralTask[]))),
      [] as GeneralTask[],
    ),
    can.postDailyUpdate(profile.role)
      ? soft(
          supabase
            .from("daily_updates")
            .select("id, created_at, project_id")
            .eq("author_id", me)
            .eq("work_date", today)
            .order("created_at", { ascending: false })
            .limit(1)
            .then((r) => (r.error ? null : (r.data?.[0] ?? null))),
          null,
        )
      : Promise.resolve(undefined),
    access.aftersales ? soft(loadMyTicketWork(supabase, me, today), null) : Promise.resolve(null),
    access.crm ? soft(loadMyFollowUpsDue(supabase, me, nowMs), []) : Promise.resolve([] as TodayItem[]),
    access.crm ? soft(loadMyNextActionsDue(supabase, me, nowMs), []) : Promise.resolve([] as TodayItem[]),
    soft(loadMyTenderWorkDue(supabase, me, nowMs), [] as TodayItem[]),
  ]);

  // Where I'm punched in (the project picked when punching in).
  const allocation =
    lastPunch?.kind === "in" && lastPunch.project_id
      ? await soft(
          supabase
            .from("projects")
            .select("name, color")
            .eq("id", lastPunch.project_id)
            .maybeSingle()
            .then((r) => r.data),
          null,
        )
      : null;

  const items: TodayItem[] = [...(tickets?.today ?? []), ...followUps, ...nextActions, ...tenderWork];
  // A task in a "done" column is done, even before it's ticked complete (same rule as My Work).
  const openTasks = tasks.filter((t) => !t.completed_at && !t.status?.is_done);
  for (const t of openTasks)
    if (t.due_date && t.due_date <= today)
      items.push({ key: `task:${t.id}`, kind: "task", title: t.title, start: null, end: null, project: t.project, href: `/projects/${t.project_id}/board?task=${t.id}`, overdue: t.due_date < today });
  const myGeneral = general.filter((t) => !t.completed_at && t.assignees.some((a) => a.id === me));
  for (const t of myGeneral)
    if (t.due_date && t.due_date <= today)
      items.push({ key: `general:${t.id}`, kind: "task", title: t.title, start: null, end: null, href: `/my-tasks?general=${t.id}`, overdue: t.due_date < today });

  const undatedTasks = openTasks.filter((t) => !t.due_date).length + myGeneral.filter((t) => !t.due_date).length;
  const laterTasks = openTasks.filter((t) => t.due_date && t.due_date > today).length + myGeneral.filter((t) => t.due_date && t.due_date > today).length;

  const dueToday = openTasks.filter((t) => t.due_date && t.due_date <= today);
  return {
    today,
    lastPunch,
    allocation,
    /** The project Today's "+ Update" / "Photo" opens the Daily Update for (null: the last one used). */
    updateProject: dailyUpdateProject({ punchedIn: lastPunch?.kind === "in" ? lastPunch.project_id : null, postedToday: update?.project_id, todayTaskProjects: dueToday.map((t) => t.project_id) }),
    items: orderToday(items),
    unscheduled: tickets?.unscheduled ?? [],
    undatedTasks,
    laterTasks,
    /** undefined: this person doesn't post daily updates; null: not posted yet today. */
    update,
  };
}

/** My CRM follow-ups due by the end of today (Malta), overdue ones included. */
async function loadMyFollowUpsDue(supabase: Db, me: string, nowMs: number): Promise<TodayItem[]> {
  const today = todayISO(new Date(nowMs));
  const end = new Date(maltaTimeMs(addDays(today, 1), 0)).toISOString();
  const { data, error } = await supabase
    .from("crm_activities")
    .select("id, subject, due_at, customer_id, as_customers(name)")
    .eq("kind", "follow_up")
    .eq("assigned_to", me)
    .is("done_at", null)
    .lt("due_at", end)
    .order("due_at")
    .limit(50);
  if (error) throw error;
  return (data ?? []).map((f) => ({
    key: `follow_up:${f.id}`,
    kind: "follow_up" as const,
    title: f.subject,
    start: null,
    end: null,
    customer: (f.as_customers as unknown as { name: string } | null)?.name ?? null,
    href: `/clients/${f.customer_id}#a-${f.id}`,
    overdue: !!f.due_at && Date.parse(f.due_at) < nowMs,
  }));
}

/** Next actions on my open opportunities due by the end of today (Malta), late ones included (database update 0077). */
async function loadMyNextActionsDue(supabase: Db, me: string, nowMs: number): Promise<TodayItem[]> {
  const today = todayISO(new Date(nowMs));
  const end = new Date(maltaTimeMs(addDays(today, 1), 0)).toISOString();
  const { data, error } = await supabase
    .from("crm_opportunities")
    .select("id, number, next_action, next_action_at, prospect_name, as_customers(name)")
    .eq("owner_id", me)
    .in("stage", ["lead", "enquiry", "survey", "quote", "negotiation"])
    .not("next_action", "is", null)
    .lt("next_action_at", end)
    .order("next_action_at")
    .limit(50);
  if (error) throw error;
  return (data ?? []).map((o) => ({
    key: `opportunity:${o.id}`,
    kind: "opportunity" as const,
    title: `${o.next_action} · OPP-${o.number}`,
    start: null,
    end: null,
    customer: (o.as_customers as unknown as { name: string } | null)?.name ?? o.prospect_name ?? null,
    href: `/crm/opportunities/${o.id}`,
    overdue: !!o.next_action_at && Date.parse(o.next_action_at) < nowMs,
  }));
}

/**
 * Tender work due by the end of today (Malta), late included (database update 0078; before it, nothing):
 * my open bid tasks, and the submission deadline of tenders I own that close today.
 */
async function loadMyTenderWorkDue(supabase: Db, me: string, nowMs: number): Promise<TodayItem[]> {
  const today = todayISO(new Date(nowMs));
  const end = new Date(maltaTimeMs(addDays(today, 1), 0)).toISOString();
  const start = new Date(maltaTimeMs(today, 0)).toISOString();
  const [tasks, closing] = await Promise.all([
    supabase
      .from("tender_tasks")
      .select("id, title, due_at, tender_id, tenders!inner(number, reference, status)")
      .eq("assignee_id", me)
      .is("done_at", null)
      .in("tenders.status", ["accepted", "submitted"])
      .lt("due_at", end)
      .order("due_at")
      .limit(50),
    supabase
      .from("tenders")
      .select("id, number, reference, title, submission_deadline")
      .eq("owner_id", me)
      .in("status", ["new", "watch", "accepted"])
      .is("cancelled_at", null)
      .gte("submission_deadline", start)
      .lt("submission_deadline", end)
      .limit(20),
  ]);
  if (tasks.error) throw tasks.error;
  const out: TodayItem[] = (tasks.data ?? []).map((k) => {
    const t = k.tenders as unknown as { number: number; reference: string };
    return { key: `tender-task:${k.id}`, kind: "tender" as const, title: `${k.title} · TND-${t.number}`, start: null, end: null, customer: t.reference, href: `/tenders/${k.tender_id}`, overdue: !!k.due_at && Date.parse(k.due_at) < nowMs };
  });
  for (const t of closing.data ?? [])
    out.push({ key: `tender-closes:${t.id}`, kind: "tender", title: `Submission closes today · TND-${t.number}`, start: null, end: null, customer: `${t.reference} · ${t.title}`, href: `/tenders/${t.id}`, overdue: Date.parse(t.submission_deadline as string) < nowMs });
  return out;
}

/** My booked visits and tickets for today, and my tickets with no visit booked. */
async function loadMyTicketWork(supabase: Db, me: string, today: string) {
  const lookups = await loadLookups(supabase);
  const [bookings, ticketsRes, plans] = await Promise.all([
    loadBookings(supabase, today, today, lookups),
    supabase
      .from("as_tickets")
      .select("id, number, subject, status, assigned_to, visit_at, visit_until, customer_id, site_id, contact_id, first_response_at, first_response_due, resolve_due, paused_since")
      .eq("assigned_to", me)
      .in("status", [...OPEN_TICKETS])
      .order("updated_at", { ascending: false })
      .limit(100),
    loadMaintList(supabase),
  ]);
  const customer = (id: string | null) => (id ? lookups.customers.find((c) => c.id === id) : undefined);
  const site = (id: string | null) => (id ? lookups.sites.find((s) => s.id === id) : undefined);
  const contactPhone = (id: string | null) => (id ? (lookups.contacts.find((c) => c.id === id)?.phone ?? null) : null);
  const tickets = ticketsRes.error ? [] : (ticketsRes.data ?? []);
  const byId = new Map(tickets.map((t) => [t.id, t]));

  const items: TodayItem[] = [];
  const booked = new Set<string>();
  for (const b of bookings ?? []) {
    if (!b.people.includes(me)) continue;
    if (b.ticket_id) booked.add(b.ticket_id);
    const t = b.ticket_id ? byId.get(b.ticket_id) : undefined;
    const c = b.customer ? customer(b.customer.id) : undefined;
    items.push({
      key: `booking:${b.id}`,
      kind: "visit",
      title: b.ticket ? b.ticket.subject : (b.plan?.title ?? "Visit"),
      start: b.starts_at,
      end: b.ends_at,
      customer: b.customer?.name ?? null,
      site: b.site?.name ?? null,
      address: b.site?.address ?? c?.address ?? null,
      phone: contactPhone(t?.contact_id ?? null) ?? c?.phone ?? null,
      href: b.ticket ? `/aftersales/tickets/${b.ticket.number}` : b.plan ? `/aftersales/maintenance/${b.plan.id}` : "/schedule?view=day",
      done: b.status === "done",
    });
  }
  // A ticket with today's visit time but no booking (set before bookings existed).
  for (const t of tickets) {
    if (booked.has(t.id) || !t.visit_at || todayISO(new Date(t.visit_at)) !== today) continue;
    const c = customer(t.customer_id);
    const s = site(t.site_id);
    items.push({
      key: `ticket:${t.id}`,
      kind: "ticket",
      title: t.subject,
      start: t.visit_at,
      end: t.visit_until ?? null,
      customer: c?.name ?? null,
      site: s?.name ?? null,
      address: s?.address ?? c?.address ?? null,
      phone: contactPhone(t.contact_id) ?? c?.phone ?? null,
      href: `/aftersales/tickets/${t.number}`,
    });
  }
  // Maintenance I'm in charge of that is due today or late (and has no booking today).
  for (const p of plans ?? []) {
    if (p.status !== "active" || p.assigned_to !== me || !p.due || p.due > today) continue;
    if ((bookings ?? []).some((b) => b.plan_id === p.id && b.people.includes(me))) continue;
    items.push({
      key: `plan:${p.id}`,
      kind: "maintenance",
      title: p.title,
      start: null,
      end: null,
      customer: p.customer.name,
      site: p.site?.name ?? null,
      href: `/aftersales/maintenance/${p.id}`,
      overdue: p.due < today,
    });
  }

  const unscheduled = tickets
    .filter((t) => isUnscheduled(t))
    .map((t) => ({ number: t.number, subject: t.subject, customer: customer(t.customer_id)?.name ?? null, site: site(t.site_id)?.name ?? null }));
  return { today: items, unscheduled };
}

// ---------------------------------------------------------------------------
// Crew (managers) and Company (administrators)
// ---------------------------------------------------------------------------
export async function loadTeamDay(supabase: Db, profile: Pick<Profile, "id" | "role">, access: Access, nowMs: number, company: boolean) {
  const today = todayISO(new Date(nowMs));
  const seesAttendance = levelAtLeast(access.attendance, "viewer");
  const attendanceManager = access.attendance === "manager";

  const [tickets, bookings, crew, status, requests, projects, plans, approvals, recent] = await Promise.all([
    access.aftersales
      ? soft(
          supabase
            .from("as_tickets")
            .select("status, assigned_to, visit_at, first_response_at, first_response_due, resolve_due, paused_since")
            .in("status", [...OPEN_TICKETS])
            .limit(1000)
            .then((r) => (r.error ? null : r.data)),
          null,
        )
      : Promise.resolve(null),
    access.aftersales ? soft(loadLookups(supabase).then((l) => loadBookings(supabase, today, addDays(today, 6), l)), null) : Promise.resolve(null),
    seesAttendance
      ? soft(
          Promise.all([loadTaPeople(supabase), loadLastPunches(supabase), loadOnLeave(supabase, today)]).then(([people, last, leave]) =>
            crewState(people, last, leave.map((l) => l.user_id), nowMs),
          ),
          null,
        )
      : Promise.resolve(null),
    soft(getDailyStatus(today), null),
    soft(getMaterialRequests(null), [] as MaterialListItem[]),
    soft(listProjects(), []),
    access.aftersales ? soft(loadMaintList(supabase), null) : Promise.resolve(null),
    company
      ? Promise.all([
          can.manageUsers(profile.role)
            ? soft(
                supabase
                  .from("profiles")
                  .select("id", { count: "exact", head: true })
                  .eq("status", "pending")
                  .then((r) => (r.error ? 0 : (r.count ?? 0))),
                0,
              )
            : Promise.resolve(0),
          attendanceManager
            ? soft(
                supabase
                  .from("ta_leave_requests")
                  .select("id", { count: "exact", head: true })
                  .eq("status", "pending")
                  .then((r) => (r.error ? 0 : (r.count ?? 0))),
                0,
              )
            : Promise.resolve(0),
          attendanceManager ? soft(loadPunchFixes(supabase, { pendingOnly: true }).then((f) => f.length), 0) : Promise.resolve(0),
        ]).then(([people, leave, fixes]) => ({ people, leave, fixes }))
      : Promise.resolve(null),
    company
      ? soft(
          supabase
            .from("notifications")
            .select("id, title, body, link, created_at, read_at")
            .order("created_at", { ascending: false })
            .limit(5)
            .then((r) => (r.error ? [] : (r.data ?? []))),
          [],
        )
      : Promise.resolve([]),
  ]);

  const open = requests.filter((r) => OPEN_STATUSES.includes(r.status));
  const clashes = bookings ? findClashes(bookings) : null;
  const todayBookings = (bookings ?? []).filter((b) => todayISO(new Date(b.starts_at)) === today);
  const missing = status ? notPosted(status) : null;

  return {
    today,
    tickets: tickets ? ticketBuckets(tickets, nowMs) : null,
    bookings: bookings
      ? {
          today: todayBookings.length,
          clashes: clashes!.ids.size,
          clashDay: clashes!.firstDay,
          nobody: nobodyBooked(bookings).length,
          nobodyDay: nobodyBooked(bookings)[0] ? todayISO(new Date(nobodyBooked(bookings)[0].starts_at)) : null,
        }
      : null,
    crew,
    // "Hasn't posted" only counts from 16:00 Malta time on a working day (same rule as Needs attention).
    updates: status ? { posted: status.reduce((n, r) => n + r.update_count, 0), missing: dailyUpdateDueAt(today, nowMs) ? missing! : [] } : null,
    materials: { open: open.length, waiting: open.filter((r) => r.status === "requested").length, late: open.filter((r) => r.late).length },
    projects: hasRole(profile.role, "manager") ? needsAttention(projects) : [],
    maintenance: plans
      ? {
          // The Maintenance list's own groups (a plan without a next date is "Date to confirm", not overdue).
          overdue: plans.filter((p) => p.status === "active" && planGroup(p, today) === "overdue").length,
          undated: plans.filter((p) => p.status === "active" && planGroup(p, today) === "undated").length,
        }
      : null,
    approvals,
    recent,
  };
}

export type MyDay = Awaited<ReturnType<typeof loadMyDay>>;
export type TeamDay = Awaited<ReturnType<typeof loadTeamDay>>;
