import "server-only";
import { computeCosting, type LeaveDay } from "@/lib/costing";
import type { SavedDay } from "@/lib/day-plan";
import type { LeaveBalance, LeaveRequest } from "@/lib/leave";
import { addDaysISO, maltaLocalToISO, type Punch } from "@/lib/attendance";
import { resolveAvatarUrls } from "@/lib/storage";
import type { createClient } from "@/lib/supabase/server";
import { fullName } from "@/lib/utils";

type Db = Awaited<ReturnType<typeof createClient>>;

export type TaPerson = { id: string; name: string; first_name: string; last_name: string; email: string; avatar_src: string | null; level: "agent" | "manager" | "viewer" };
export type TaLocation = { id: string; name: string; project_id: string | null; lat: number; lng: number; radius_m: number; active: boolean };

const PUNCH_COLS = "id, user_id, kind, at, place, location_name, distance_m, accuracy_m, lat, lng, project_id, note, source, edited_at, edit_reason, original_at, project_place, project_location_name, project_distance_m";

/** My latest punch (null: never punched, or no access / before database update 0040). */
export async function myLastPunch(supabase: Db, me: string): Promise<Punch | null> {
  const { data, error } = await supabase.from("ta_punches").select(PUNCH_COLS).eq("user_id", me).order("at", { ascending: false }).order("seq", { ascending: false }).limit(1).maybeSingle();
  if (error) return null;
  return (data as Punch | null) ?? null;
}

/** Punches whose shifts may fall between two Malta dates (a day either side for shifts over midnight). */
export async function loadPunches(supabase: Db, from: string, to: string, user?: string | null): Promise<Punch[]> {
  let q = supabase
    .from("ta_punches")
    .select(PUNCH_COLS)
    .gte("at", maltaLocalToISO(`${addDaysISO(from, -1)}T00:00`)!)
    .lt("at", maltaLocalToISO(`${addDaysISO(to, 2)}T00:00`)!)
    .order("at")
    .limit(10000);
  if (user) q = q.eq("user_id", user);
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []) as Punch[];
}

/** Everyone with Time & Attendance (administrators included), with photos. */
export async function loadTaPeople(supabase: Db): Promise<TaPerson[]> {
  const { data } = await supabase.rpc("module_members", { p_module: "attendance" });
  const members = data ?? [];
  const { data: profiles } = members.length
    ? await supabase.from("profiles").select("id, avatar_url").in("id", members.map((m) => m.user_id))
    : { data: [] as { id: string; avatar_url: string | null }[] };
  const avatar = new Map((profiles ?? []).map((p) => [p.id, p.avatar_url]));
  const urls = await resolveAvatarUrls(supabase, members.map((m) => avatar.get(m.user_id) ?? null));
  return members.map((m, i) => ({ id: m.user_id, name: fullName(m), first_name: m.first_name, last_name: m.last_name, email: m.email, avatar_src: urls[i], level: m.level }));
}

/** Each person's latest punch. */
export async function loadLastPunches(supabase: Db): Promise<Punch[]> {
  const { data, error } = await supabase.rpc("ta_last_punches");
  if (error) throw error;
  return (data ?? []) as unknown as Punch[];
}

export async function loadLocations(supabase: Db): Promise<TaLocation[]> {
  const { data, error } = await supabase.from("ta_locations").select("id, name, project_id, lat, lng, radius_m, active").order("name");
  if (error) throw error;
  return data ?? [];
}

export type TaEmployee = {
  user_id: string;
  employee_no: string | null;
  position: string | null;
  start_date: string | null;
  daily_hours: number;
  work_days: number[];
  ot_multiplier: number;
  annual_leave_hours: number;
};
export type TaEmployeePrivate = { user_id: string; id_card_no: string | null; hourly_cost: number | null };
export type TaLeaveType = { id: string; name: string; paid: boolean; deducts_annual: boolean; needs_certificate: boolean; color: string; position: number; active: boolean };
export type TaSettings = { ot_after_daily_hours: number; ot_saturday: boolean; ot_sunday: boolean; ot_public_holidays: boolean };

export const EMPLOYEE_DEFAULTS: Omit<TaEmployee, "user_id"> = {
  employee_no: null,
  position: null,
  start_date: null,
  daily_hours: 8,
  work_days: [1, 2, 3, 4, 5],
  ot_multiplier: 1.5,
  annual_leave_hours: 192,
};

const num = (v: unknown) => (v == null ? null : Number(v));

/** Employment details (everyone this person may see). Throws before database update 0044. */
export async function loadEmployees(supabase: Db): Promise<TaEmployee[]> {
  const { data, error } = await supabase.from("ta_employees").select("user_id, employee_no, position, start_date, daily_hours, work_days, ot_multiplier, annual_leave_hours");
  if (error) throw error;
  return (data ?? []).map((e) => ({ ...e, daily_hours: Number(e.daily_hours), ot_multiplier: Number(e.ot_multiplier), annual_leave_hours: Number(e.annual_leave_hours) }));
}

/** ID card numbers and hourly costs — administrators and HR only (others get nothing). */
export async function loadEmployeePrivate(supabase: Db): Promise<TaEmployeePrivate[]> {
  const { data } = await supabase.from("ta_employee_private").select("user_id, id_card_no, hourly_cost");
  return (data ?? []).map((p) => ({ ...p, hourly_cost: num(p.hourly_cost) }));
}

export async function loadLeaveTypes(supabase: Db): Promise<TaLeaveType[]> {
  const { data, error } = await supabase.from("ta_leave_types").select("id, name, paid, deducts_annual, needs_certificate, color, position, active").order("position").order("name");
  if (error) throw error;
  return data ?? [];
}

export async function loadTaSettings(supabase: Db): Promise<TaSettings> {
  const { data, error } = await supabase.from("ta_settings").select("ot_after_daily_hours, ot_saturday, ot_sunday, ot_public_holidays").maybeSingle();
  if (error) throw error;
  return data
    ? { ...data, ot_after_daily_hours: Number(data.ot_after_daily_hours) }
    : { ot_after_daily_hours: 8, ot_saturday: true, ot_sunday: true, ot_public_holidays: true };
}

// ---------------------------------------------------------------------------
// Leave (stage 2)
// ---------------------------------------------------------------------------

/** Leave requests (RLS: my own, or everyone's for managers/HR), newest first, with their days. */
export async function loadLeaveRequests(supabase: Db, opts: { user?: string | null; from?: string; to?: string; limit?: number } = {}): Promise<LeaveRequest[]> {
  let q = supabase
    .from("ta_leave_requests")
    .select("id, user_id, type_id, start_date, end_date, unit, note, status, requested_by, decided_by, decided_at, decision_note, certificate_path, certificate_name, created_at")
    .order("start_date", { ascending: false })
    .limit(opts.limit ?? 300);
  if (opts.user) q = q.eq("user_id", opts.user);
  if (opts.from) q = q.gte("end_date", opts.from);
  if (opts.to) q = q.lte("start_date", opts.to);
  const { data, error } = await q;
  if (error) throw error;
  const reqs = data ?? [];
  if (!reqs.length) return [];
  const { data: days } = await supabase.from("ta_leave_days").select("request_id, day, hours, status").in("request_id", reqs.map((r) => r.id)).order("day");
  const byReq = new Map<string, LeaveRequest["days"]>();
  for (const d of days ?? []) byReq.set(d.request_id, [...(byReq.get(d.request_id) ?? []), { day: d.day, hours: Number(d.hours), status: d.status }]);
  return reqs.map((r) => ({ ...r, days: byReq.get(r.id) ?? [] }));
}

export async function loadLeaveBalance(supabase: Db, user: string, year: number): Promise<LeaveBalance | null> {
  const { data, error } = await supabase.rpc("ta_leave_balance", { p_user: user, p_year: year });
  if (error || !data) return null;
  const b = data as Record<string, unknown>;
  return {
    year: Number(b.year), allowance: Number(b.allowance), adjustments: Number(b.adjustments), taken: Number(b.taken), booked: Number(b.booked),
    pending: Number(b.pending), remaining: Number(b.remaining), daily_hours: Number(b.daily_hours),
  };
}

/** Malta public holidays between two dates. */
export async function loadHolidays(supabase: Db, from: string, to: string): Promise<{ day: string; name: string }[]> {
  const { data } = await supabase.from("as_holidays").select("day, name").gte("day", from).lte("day", to).order("day");
  return data ?? [];
}

export async function loadOnLeave(supabase: Db, day?: string): Promise<{ user_id: string; type_name: string; color: string; hours: number }[]> {
  const { data, error } = await supabase.rpc("ta_on_leave", { p_day: day ?? null });
  if (error) return [];
  return (data ?? []).map((r) => ({ ...r, hours: Number(r.hours) }));
}

export async function loadLeaveAdjustments(supabase: Db, user: string): Promise<{ id: string; year: number; hours: number; reason: string; created_at: string }[]> {
  const { data } = await supabase.from("ta_leave_adjustments").select("id, year, hours, reason, created_at").eq("user_id", user).order("created_at", { ascending: false }).limit(50);
  return (data ?? []).map((a) => ({ ...a, hours: Number(a.hours) }));
}

// ---------------------------------------------------------------------------
// Daily hours (stage 3)
// ---------------------------------------------------------------------------

/** Approved days (with their lines) between two dates. Empty before database update 0046. */
export async function loadDays(supabase: Db, from: string, to: string, user?: string | null): Promise<SavedDay[]> {
  let q = supabase.from("ta_days").select("user_id, day, status, note, approved_by, approved_at").gte("day", from).lte("day", to).limit(5000);
  if (user) q = q.eq("user_id", user);
  const { data, error } = await q;
  if (error || !data?.length) return [];
  let lq = supabase.from("ta_day_lines").select("user_id, day, kind, project_id, ticket_id, label, start_time, end_time, break_min, minutes, position").gte("day", from).lte("day", to).order("position").limit(20000);
  if (user) lq = lq.eq("user_id", user);
  const { data: lines } = await lq;
  const key = (u: string, d: string) => `${u}|${d}`;
  const byDay = new Map<string, SavedDay["lines"]>();
  for (const l of lines ?? [])
    byDay.set(key(l.user_id, l.day), [
      ...(byDay.get(key(l.user_id, l.day)) ?? []),
      { kind: l.kind, project_id: l.project_id, ticket_id: l.ticket_id, label: l.label, start: l.start_time.slice(0, 5), end: l.end_time.slice(0, 5), break_min: l.break_min, minutes: l.minutes },
    ]);
  return data.map((d) => ({ ...d, lines: byDay.get(key(d.user_id, d.day)) ?? [] }));
}

export type PunchFixRequest = { id: string; user_id: string; kind: "in" | "out"; at: string; reason: string; status: "pending" | "approved" | "rejected" | "cancelled"; decision_note: string | null; created_at: string };

export async function loadPunchFixes(supabase: Db, opts: { user?: string | null; pendingOnly?: boolean } = {}): Promise<PunchFixRequest[]> {
  let q = supabase.from("ta_punch_requests").select("id, user_id, kind, at, reason, status, decision_note, created_at").order("created_at", { ascending: false }).limit(100);
  if (opts.user) q = q.eq("user_id", opts.user);
  if (opts.pendingOnly) q = q.eq("status", "pending");
  const { data, error } = await q;
  return error ? [] : (data ?? []);
}

/** Open and recent Aftersales tickets for "ticket" lines (only for people with Aftersales; otherwise none). */
export async function loadTicketChoices(supabase: Db): Promise<{ id: string; ref: string; subject: string }[]> {
  const { data, error } = await supabase.from("as_tickets").select("id, number, subject").order("number", { ascending: false }).limit(300);
  if (error) return [];
  return (data ?? []).map((t) => ({ id: t.id, ref: `OGT-${t.number}`, subject: t.subject }));
}

// ---------------------------------------------------------------------------
// Costing and reports (stage 4)
// ---------------------------------------------------------------------------

/** Everything for a period's costing, computed. Costs only when the viewer is an administrator or HR. */
export async function loadCosting(supabase: Db, from: string, to: string, opts: { today: string; nowMs: number; withCost: boolean }) {
  const [people, employees, priv, settings, holidays, punches, days, types, tickets] = await Promise.all([
    loadTaPeople(supabase),
    loadEmployees(supabase),
    opts.withCost ? loadEmployeePrivate(supabase) : Promise.resolve([] as TaEmployeePrivate[]),
    loadTaSettings(supabase),
    loadHolidays(supabase, from, to),
    loadPunches(supabase, from, to),
    loadDays(supabase, from, to),
    loadLeaveTypes(supabase),
    loadTicketChoices(supabase),
  ]);
  // Approved leave days in the period, with their type.
  const { data: ld } = await supabase.from("ta_leave_days").select("request_id, user_id, day, hours").eq("status", "approved").gte("day", from).lte("day", to).limit(20000);
  const reqIds = [...new Set((ld ?? []).map((d) => d.request_id))];
  const { data: reqs } = reqIds.length ? await supabase.from("ta_leave_requests").select("id, type_id").in("id", reqIds) : { data: [] as { id: string; type_id: string }[] };
  const typeOf = new Map((reqs ?? []).map((r) => [r.id, r.type_id]));
  const leave: LeaveDay[] = (ld ?? []).map((d) => ({ user_id: d.user_id, day: d.day, hours: Number(d.hours), type_id: typeOf.get(d.request_id) ?? "" }));

  // Projects (name and budget hours) that appear, and approved hours to date for the budget.
  const { data: projectRows } = await supabase.from("projects").select("id, name, budget_hours").eq("is_template", false).limit(2000);
  const projects = Object.fromEntries((projectRows ?? []).map((p) => [p.id, { name: p.name, budget_hours: p.budget_hours == null ? null : Number(p.budget_hours) }]));

  const result = computeCosting({
    from,
    to,
    today: opts.today,
    nowMs: opts.nowMs,
    people: people.map((p) => ({ id: p.id, name: p.name })),
    schedules: Object.fromEntries(employees.map((e) => [e.user_id, { daily_hours: e.daily_hours, work_days: e.work_days, ot_multiplier: e.ot_multiplier }])),
    rates: opts.withCost ? Object.fromEntries(priv.filter((x) => x.hourly_cost != null).map((x) => [x.user_id, Number(x.hourly_cost)])) : {},
    rules: settings,
    holidays: new Set(holidays.map((h) => h.day)),
    punches,
    days,
    leave,
    leaveTypes: Object.fromEntries(types.map((t) => [t.id, { name: t.name, paid: t.paid }])),
    projects,
    tickets: Object.fromEntries(tickets.map((t) => [t.id, `${t.ref} – ${t.subject}`])),
  });

  const ids = result.projects.filter((r) => r.kind === "project" && r.id).map((r) => r.id!);
  const toDate: Record<string, number> = {};
  if (ids.length) {
    const { data: lines } = await supabase.from("ta_day_lines").select("project_id, minutes").in("project_id", ids).limit(100000);
    for (const l of lines ?? []) if (l.project_id) toDate[l.project_id] = (toDate[l.project_id] ?? 0) + l.minutes;
  }
  const missingCostFor = opts.withCost ? people.filter((p) => !priv.some((x) => x.user_id === p.id && x.hourly_cost != null)).map((p) => p.name) : [];
  return { ...result, people, holidays, toDate, leaveTypeNames: types.map((t) => t.name), missingCostFor };
}
