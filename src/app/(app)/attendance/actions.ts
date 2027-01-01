"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { Result } from "@/app/(app)/projects/actions";
import { isShortMapsLink, maltaLocalToISO, parseMapsLocation, type Punch } from "@/lib/attendance";
import { resolveShortMapsLink } from "@/lib/maps-link";
import { hasRole } from "@/lib/auth/roles";
import { getCurrentProfile } from "@/lib/auth/session";
import { getModuleLevel, type ModuleLevel } from "@/lib/modules";
import { createClient } from "@/lib/supabase/server";
import {
  addPunchSchema,
  approveDaySchema,
  punchFixSchema,
  certificateSchema,
  editPunchSchema,
  employeeSchema,
  leaveAdjustmentSchema,
  leaveBulkAdjustSchema,
  leaveCancelDaysSchema,
  leaveChangeSchema,
  leaveDecisionSchema,
  leaveRequestSchema,
  leaveTypeSchema,
  locationSchema,
  otSettingsSchema,
  projectBudgetSchema,
  punchSchema,
} from "@/lib/validation/attendance";
import { queuePush } from "@/lib/notify/queue";

const fail = (error: string): Result<never> => ({ ok: false, error });
const first = (e: z.ZodError) => e.issues[0]?.message ?? "Check the details";
const friendly = (m: string) =>
  /does not exist|schema cache|ta_punch/.test(m) && /function|relation|schema cache/.test(m)
    ? "Run database update 0040 first."
    : /row-level security|permission denied|don't have Time/.test(m)
      ? "You don't have access to do that."
      : m.replace(/^ERROR:\s*/, "");

/** Signed in, active and allowed to use Time & Attendance (managers for some actions). */
async function member(minimum: ModuleLevel = "agent") {
  const me = await getCurrentProfile();
  if (!me || me.status !== "active") return null;
  const level = await getModuleLevel(me, "attendance");
  if (!level || (minimum === "manager" && level !== "manager")) return null;
  return me;
}

const refresh = () => {
  revalidatePath("/attendance", "layout");
  revalidatePath("/home");
};

/** Punch in or out. The time is the server's (or when it was tapped, if sent later). */
export async function punch(raw: unknown): Promise<Result<Punch>> {
  // Sign-in expired: the phone keeps the punch and sends it after signing in again (Sync Centre).
  if (!(await getCurrentProfile())) return fail("SIGNED_OUT");
  const me = await member();
  if (!me) return fail("You don't have Time & Attendance.");
  const parsed = punchSchema.safeParse(raw);
  if (!parsed.success) return fail(first(parsed.error));
  const v = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("ta_punch", {
    p_kind: v.kind,
    p_lat: v.lat,
    p_lng: v.lng,
    p_accuracy: v.accuracy,
    p_project: v.project_id,
    p_note: v.note,
    p_client_time: v.client_time,
    p_client_ref: v.client_ref,
  });
  if (error) return fail(friendly(error.message));
  refresh();
  return { ok: true, data: data as unknown as Punch };
}

/** Remembers that this person has read the location notice (on their account). */
export async function acknowledgeAttendanceNotice(): Promise<Result> {
  const me = await member();
  if (!me) return fail("You don't have Time & Attendance.");
  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ data: { attendance_notice_at: new Date().toISOString() } });
  return error ? fail("Couldn't save — check your connection.") : { ok: true };
}

/** Managers: add a missed punch for someone (with a reason). */
export async function addPunch(raw: unknown): Promise<Result> {
  const me = await member("manager");
  if (!me) return fail("Only Time & Attendance managers can do that.");
  const parsed = addPunchSchema.safeParse(raw);
  if (!parsed.success) return fail(first(parsed.error));
  const at = maltaLocalToISO(parsed.data.local);
  if (!at) return fail("Choose the date and time");
  if (Date.parse(at) > Date.now() + 60_000) return fail("That time is in the future.");
  const supabase = await createClient();
  const { error } = await supabase
    .from("ta_punches")
    .insert({ user_id: parsed.data.user_id, kind: parsed.data.kind, at, source: "manager", edit_reason: parsed.data.reason });
  if (error) return fail(friendly(error.message));
  refresh();
  return { ok: true };
}

/** Managers: correct a punch's time or in/out (with a reason; kept in the audit log). */
export async function editPunch(raw: unknown): Promise<Result> {
  const me = await member("manager");
  if (!me) return fail("Only Time & Attendance managers can do that.");
  const parsed = editPunchSchema.safeParse(raw);
  if (!parsed.success) return fail(first(parsed.error));
  const at = maltaLocalToISO(parsed.data.local);
  if (!at) return fail("Choose the date and time");
  if (Date.parse(at) > Date.now() + 60_000) return fail("That time is in the future.");
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("ta_punches")
    .update({ at, kind: parsed.data.kind, edit_reason: parsed.data.reason })
    .eq("id", parsed.data.id)
    .select("id");
  if (error) return fail(friendly(error.message));
  if (!data?.length) return fail("Punch not found.");
  refresh();
  return { ok: true };
}

/** Managers: delete a punch made by mistake (kept in the audit log). */
export async function deletePunch(id: string): Promise<Result> {
  const me = await member("manager");
  if (!me) return fail("Only Time & Attendance managers can do that.");
  if (!z.string().uuid().safeParse(id).success) return fail("Invalid punch");
  const supabase = await createClient();
  const { error } = await supabase.from("ta_punches").delete().eq("id", id);
  if (error) return fail(friendly(error.message));
  refresh();
  return { ok: true };
}

/** Managers: add or change a work location. */
export async function saveLocation(raw: unknown): Promise<Result> {
  const me = await member("manager");
  if (!me) return fail("Only Time & Attendance managers can do that.");
  const parsed = locationSchema.safeParse(raw);
  if (!parsed.success) return fail(first(parsed.error));
  const { id, ...row } = parsed.data;
  const supabase = await createClient();
  const { error } = id ? await supabase.from("ta_locations").update(row).eq("id", id) : await supabase.from("ta_locations").insert(row);
  if (error) return fail(friendly(error.message));
  refresh();
  return { ok: true };
}

export async function deleteLocation(id: string): Promise<Result> {
  const me = await member("manager");
  if (!me) return fail("Only Time & Attendance managers can do that.");
  if (!z.string().uuid().safeParse(id).success) return fail("Invalid location");
  const supabase = await createClient();
  const { error } = await supabase.from("ta_locations").delete().eq("id", id);
  if (error) return fail(friendly(error.message));
  refresh();
  return { ok: true };
}

/** Managers: the place in a Google Maps share link (maps.app.goo.gl/…). */
export async function readMapsLink(link: string): Promise<Result<{ lat: number; lng: number }>> {
  // Time & Attendance managers, and project managers setting their project's site.
  const me = (await member("manager")) ?? (await getCurrentProfile());
  if (!me || me.status !== "active" || !hasRole(me.role, "manager")) return fail("Only managers can do that.");
  if (typeof link !== "string" || link.length > 2000) return fail("That isn't a Google Maps link.");
  const direct = parseMapsLocation(link);
  if (direct) return { ok: true, data: direct };
  if (!isShortMapsLink(link)) return fail("That isn't a Google Maps link.");
  try {
    const found = await resolveShortMapsLink(link);
    return found ? { ok: true, data: found } : fail("That link doesn't include the exact spot. In Google Maps, press and hold the spot (on a computer, right-click it) and copy the numbers instead.");
  } catch {
    return fail("Couldn't open that link right now. Try again, or copy the numbers from Google Maps instead.");
  }
}

const projectSiteSchema = z.object({
  project_id: z.string().uuid(),
  lat: z.number().finite().min(-90).max(90),
  lng: z.number().finite().min(-180).max(180),
  radius_m: z.number().int().min(20).max(5000),
});

/** Project managers: where the project's site is (its work location for Time & Attendance). */
export async function saveProjectSite(raw: unknown): Promise<Result> {
  const me = await getCurrentProfile();
  if (!me || me.status !== "active" || !hasRole(me.role, "manager")) return fail("Only managers can do that.");
  const parsed = projectSiteSchema.safeParse(raw);
  if (!parsed.success) return fail("Set the site's location first.");
  const { project_id, lat, lng, radius_m } = parsed.data;
  const supabase = await createClient();
  const { data: project } = await supabase.from("projects").select("name").eq("id", project_id).maybeSingle();
  if (!project) return fail("Project not found.");
  const { data: existing, error: readError } = await supabase.from("ta_locations").select("id").eq("project_id", project_id).order("created_at").limit(1);
  if (readError) return fail(/does not exist|schema cache/.test(readError.message) ? "Run database updates 0040 and 0043 first." : readError.message);
  const { error } = existing?.length
    ? await supabase.from("ta_locations").update({ lat, lng, radius_m, active: true }).eq("id", existing[0].id)
    : await supabase.from("ta_locations").insert({ name: project.name.slice(0, 120), project_id, lat, lng, radius_m });
  if (error) return fail(/row-level security/.test(error.message) ? "Only this project's managers can set its site (database update 0043)." : friendly(error.message));
  revalidatePath(`/projects/${project_id}/settings`);
  revalidatePath("/attendance", "layout");
  return { ok: true };
}

export async function removeProjectSite(locationId: string, projectId: string): Promise<Result> {
  const me = await getCurrentProfile();
  if (!me || me.status !== "active" || !hasRole(me.role, "manager")) return fail("Only managers can do that.");
  if (!z.string().uuid().safeParse(locationId).success || !z.string().uuid().safeParse(projectId).success) return fail("Invalid site");
  const supabase = await createClient();
  const { error } = await supabase.from("ta_locations").delete().eq("id", locationId).eq("project_id", projectId);
  if (error) return fail(friendly(error.message));
  revalidatePath(`/projects/${projectId}/settings`);
  revalidatePath("/attendance", "layout");
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Stage 1: employee details, leave types, overtime rules (administrators and HR)
// ---------------------------------------------------------------------------

/** Administrators, or HR ("view & export only") in Time & Attendance. */
async function hr() {
  const me = await getCurrentProfile();
  if (!me || me.status !== "active") return null;
  if (me.role === "admin") return me;
  return (await getModuleLevel(me, "attendance")) === "viewer" ? me : null;
}
const need0044 = (m: string) => (/does not exist|schema cache/.test(m) ? "Run database update 0044 first." : friendly(m));

export async function saveEmployee(raw: unknown): Promise<Result> {
  const me = await hr();
  if (!me) return fail("Only administrators and HR can change employee details.");
  const parsed = employeeSchema.safeParse(raw);
  if (!parsed.success) return fail(first(parsed.error));
  const { id_card_no, hourly_cost, ...details } = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.from("ta_employees").upsert({ ...details, work_days: [...new Set(details.work_days)].sort() }, { onConflict: "user_id" });
  if (error) return fail(/duplicate key.*employee_no/.test(error.message) ? "That employee number is already used by someone else." : need0044(error.message));
  const { error: e2 } = await supabase
    .from("ta_employee_private")
    .upsert({ user_id: details.user_id, id_card_no, hourly_cost: hourly_cost ?? null }, { onConflict: "user_id" });
  if (e2) return fail(need0044(e2.message));
  revalidatePath("/attendance", "layout");
  revalidatePath("/profile");
  return { ok: true };
}

export async function saveLeaveType(raw: unknown): Promise<Result> {
  const me = await hr();
  if (!me) return fail("Only administrators and HR can change leave types.");
  const parsed = leaveTypeSchema.safeParse(raw);
  if (!parsed.success) return fail(first(parsed.error));
  const { id, ...row } = parsed.data;
  const supabase = await createClient();
  const { error } = id
    ? await supabase.from("ta_leave_types").update(row).eq("id", id)
    : await supabase.from("ta_leave_types").insert({ ...row, position: 100 });
  if (error) return fail(need0044(error.message));
  revalidatePath("/attendance", "layout");
  return { ok: true };
}

export async function saveOtSettings(raw: unknown): Promise<Result> {
  const me = await hr();
  if (!me) return fail("Only administrators and HR can change the overtime rules.");
  const parsed = otSettingsSchema.safeParse(raw);
  if (!parsed.success) return fail(first(parsed.error));
  const supabase = await createClient();
  const { error } = await supabase.from("ta_settings").update({ ...parsed.data, updated_by: me.id }).eq("id", true);
  if (error) return fail(need0044(error.message));
  revalidatePath("/attendance", "layout");
  return { ok: true };
}

/** Project managers: the project's budget hours (for costing in Time & Attendance). */
export async function saveProjectBudget(raw: unknown): Promise<Result> {
  const me = await getCurrentProfile();
  if (!me || me.status !== "active" || !hasRole(me.role, "manager")) return fail("Only managers can do that.");
  const parsed = projectBudgetSchema.safeParse(raw);
  if (!parsed.success) return fail("Enter the budget hours as a number.");
  const supabase = await createClient();
  const { data, error } = await supabase.from("projects").update({ budget_hours: parsed.data.budget_hours }).eq("id", parsed.data.project_id).select("id");
  if (error) return fail(need0044(error.message));
  if (!data?.length) return fail("Only this project's managers can change it.");
  revalidatePath(`/projects/${parsed.data.project_id}/settings`);
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Stage 2: leave
// ---------------------------------------------------------------------------
const need0045 = (m: string) => (/does not exist|schema cache|ta_request_leave|ta_leave/.test(m) && /function|relation|schema cache/.test(m) ? "Run database update 0045 first." : friendly(m));
const refreshLeave = () => {
  revalidatePath("/attendance", "layout");
  revalidatePath("/home");
};

/** Apply for leave (for yourself; managers can apply for someone). */
export async function requestLeave(raw: unknown): Promise<Result<{ id: string }>> {
  const me = await member();
  if (!me) return fail("You don't have Time & Attendance.");
  const parsed = leaveRequestSchema.safeParse(raw);
  if (!parsed.success) return fail(first(parsed.error));
  const v = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("ta_request_leave", {
    p_user: v.user_id ?? me.id,
    p_type: v.type_id,
    p_from: v.from,
    p_to: v.to,
    p_unit: v.unit,
    p_hours: v.unit === "hours" ? v.hours : null,
    p_note: v.note,
    // Only sent when used, so applying works before database update 0058.
    ...(v.approve ? { p_approve: true } : {}),
  });
  if (error) return fail(need0058(error.message));
  await queuePush();
  refreshLeave();
  return { ok: true, data: { id: data as string } };
}

/** Managers: approve some or all days (the rest are not approved). */
export async function decideLeave(raw: unknown): Promise<Result<{ status: string }>> {
  const me = await member("manager");
  if (!me) return fail("Only Time & Attendance managers and administrators approve leave.");
  const parsed = leaveDecisionSchema.safeParse(raw);
  if (!parsed.success) return fail(first(parsed.error));
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("ta_decide_leave", { p_request: parsed.data.request_id, p_approve: parsed.data.approve, p_note: parsed.data.note });
  if (error) return fail(need0045(error.message));
  await queuePush();
  refreshLeave();
  return { ok: true, data: { status: data as string } };
}

export async function cancelLeave(requestId: string): Promise<Result> {
  const me = await member();
  if (!me) return fail("You don't have Time & Attendance.");
  if (!z.string().uuid().safeParse(requestId).success) return fail("Invalid request");
  const supabase = await createClient();
  const { error } = await supabase.rpc("ta_cancel_leave", { p_request: requestId });
  if (error) return fail(need0045(error.message));
  await queuePush();
  refreshLeave();
  return { ok: true };
}

const need0058 = (m: string) => (/p_approve|ta_change_leave|ta_cancel_leave_days/.test(m) && /function|schema cache/.test(m) ? "Run database update 0058 first." : need0045(m));

/** Managers: cancel some days of a request (e.g. they came back early). */
export async function cancelLeaveDays(raw: unknown): Promise<Result<{ status: string }>> {
  const me = await member("manager");
  if (!me) return fail("Only Time & Attendance managers and administrators change leave.");
  const parsed = leaveCancelDaysSchema.safeParse(raw);
  if (!parsed.success) return fail(first(parsed.error));
  const v = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("ta_cancel_leave_days", { p_request: v.request_id, p_days: v.days, p_reason: v.reason });
  if (error) return fail(need0058(error.message));
  await queuePush();
  refreshLeave();
  return { ok: true, data: { status: data as string } };
}

/** Managers: change the type, dates or how much of a request. */
export async function changeLeave(raw: unknown): Promise<Result<{ status: string }>> {
  const me = await member("manager");
  if (!me) return fail("Only Time & Attendance managers and administrators change leave.");
  const parsed = leaveChangeSchema.safeParse(raw);
  if (!parsed.success) return fail(first(parsed.error));
  const v = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("ta_change_leave", {
    p_request: v.request_id,
    p_type: v.type_id,
    p_from: v.from,
    p_to: v.to,
    p_unit: v.unit,
    p_hours: v.unit === "hours" ? v.hours : null,
    p_reason: v.reason,
  });
  if (error) return fail(need0058(error.message));
  await queuePush();
  refreshLeave();
  return { ok: true, data: { status: data as string } };
}

/** Administrators and HR: opening balances for several people at once. */
export async function adjustLeaveBulk(raw: unknown): Promise<Result<{ count: number }>> {
  const me = await hr();
  if (!me) return fail("Only administrators and HR can change leave balances.");
  const parsed = leaveBulkAdjustSchema.safeParse(raw);
  if (!parsed.success) return fail(first(parsed.error));
  const { year, reason, rows } = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.from("ta_leave_adjustments").insert(rows.map((r) => ({ user_id: r.user_id, year, hours: r.hours, reason, created_by: me.id })));
  if (error) return fail(need0045(error.message));
  refreshLeave();
  revalidatePath("/attendance/employees", "layout");
  return { ok: true, data: { count: rows.length } };
}

/** Administrators and HR: add or take off hours (e.g. leave already taken before using the app). */
export async function adjustLeave(raw: unknown): Promise<Result> {
  const me = await hr();
  if (!me) return fail("Only administrators and HR can change leave balances.");
  const parsed = leaveAdjustmentSchema.safeParse(raw);
  if (!parsed.success) return fail(first(parsed.error));
  const supabase = await createClient();
  const { error } = await supabase.from("ta_leave_adjustments").insert({ ...parsed.data, created_by: me.id });
  if (error) return fail(need0045(error.message));
  refreshLeave();
  return { ok: true };
}

/** Where to upload a certificate for a request (the browser uploads it straight to storage). */
export async function certificateUpload(raw: unknown): Promise<Result<{ path: string; token: string }>> {
  const me = await member();
  if (!me) return fail("You don't have Time & Attendance.");
  const parsed = certificateSchema.safeParse(raw);
  if (!parsed.success) return fail(first(parsed.error));
  const supabase = await createClient();
  const { data: req } = await supabase.from("ta_leave_requests").select("id, user_id").eq("id", parsed.data.request_id).maybeSingle();
  if (!req) return fail("Request not found");
  const ext = parsed.data.file_name.split(".").pop()?.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5) || "pdf";
  const path = `${req.user_id}/${req.id}/certificate-${Date.now()}.${ext}`;
  const { data, error } = await supabase.storage.from("leave-files").createSignedUploadUrl(path);
  if (error || !data) return fail("Couldn't prepare the upload. " + (error?.message ?? ""));
  return { ok: true, data: { path, token: data.token } };
}

export async function attachCertificate(requestId: string, path: string, fileName: string): Promise<Result> {
  const me = await member();
  if (!me) return fail("You don't have Time & Attendance.");
  const supabase = await createClient();
  const { error } = await supabase.rpc("ta_attach_certificate", { p_request: requestId, p_path: path, p_name: fileName.slice(0, 255) });
  if (error) return fail(need0045(error.message));
  refreshLeave();
  return { ok: true };
}

export async function certificateLink(requestId: string): Promise<Result<{ url: string }>> {
  const me = await member();
  if (!me) return fail("You don't have Time & Attendance.");
  const supabase = await createClient();
  const { data: req } = await supabase.from("ta_leave_requests").select("certificate_path").eq("id", requestId).maybeSingle();
  if (!req?.certificate_path) return fail("No certificate");
  const { data, error } = await supabase.storage.from("leave-files").createSignedUrl(req.certificate_path, 300);
  if (error || !data) return fail("Couldn't open the file");
  return { ok: true, data: { url: data.signedUrl } };
}

// ---------------------------------------------------------------------------
// Stage 3: daily hours and correction requests
// ---------------------------------------------------------------------------
const need0046 = (m: string) => (/does not exist|schema cache/.test(m) && /ta_approve_day|ta_days|ta_punch_requests|ta_request_punch_fix|function|relation/.test(m) ? "Run database update 0046 first." : friendly(m));

/** Managers: save and approve a person's day (lines per project / ticket / other job). */
export async function approveDay(raw: unknown): Promise<Result<{ minutes: number }>> {
  const me = await member("manager");
  if (!me) return fail("Only Time & Attendance managers and administrators approve hours.");
  const parsed = approveDaySchema.safeParse(raw);
  if (!parsed.success) return fail(first(parsed.error));
  const v = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("ta_approve_day", {
    p_user: v.user_id,
    p_day: v.day,
    p_status: v.status,
    p_lines: v.lines.map((l) => ({ ...l, label: l.label || null })),
    p_note: v.note,
    p_reason: v.reason,
  });
  if (error) return fail(need0046(error.message));
  revalidatePath("/attendance", "layout");
  return { ok: true, data: { minutes: Number(data) } };
}

/** Managers: approve several people's days as drafted from their punches. */
export async function approveDrafted(items: unknown): Promise<Result<{ approved: number; failed: string[] }>> {
  const me = await member("manager");
  if (!me) return fail("Only Time & Attendance managers and administrators approve hours.");
  const parsed = z.array(approveDaySchema).max(300).safeParse(items);
  if (!parsed.success) return fail(first(parsed.error));
  const supabase = await createClient();
  let approved = 0;
  const failed: string[] = [];
  for (const v of parsed.data) {
    const { error } = await supabase.rpc("ta_approve_day", { p_user: v.user_id, p_day: v.day, p_status: v.status, p_lines: v.lines, p_note: v.note, p_reason: null });
    if (error) failed.push(v.user_id);
    else approved++;
  }
  revalidatePath("/attendance", "layout");
  return { ok: true, data: { approved, failed } };
}

export async function reopenDay(userId: string, day: string, reason: string): Promise<Result> {
  const me = await member("manager");
  if (!me) return fail("Only Time & Attendance managers and administrators approve hours.");
  const supabase = await createClient();
  const { error } = await supabase.rpc("ta_reopen_day", { p_user: userId, p_day: day, p_reason: reason });
  if (error) return fail(need0046(error.message));
  revalidatePath("/attendance", "layout");
  return { ok: true };
}

/** Employees: ask a manager to correct a punch. */
export async function requestPunchFix(raw: unknown): Promise<Result> {
  const me = await member();
  if (!me) return fail("You don't have Time & Attendance.");
  const parsed = punchFixSchema.safeParse(raw);
  if (!parsed.success) return fail(first(parsed.error));
  const at = maltaLocalToISO(parsed.data.local);
  if (!at) return fail("Choose the date and time");
  const supabase = await createClient();
  const { error } = await supabase.rpc("ta_request_punch_fix", { p_kind: parsed.data.kind, p_at: at, p_reason: parsed.data.reason });
  if (error) return fail(need0046(error.message));
  await queuePush();
  revalidatePath("/attendance", "layout");
  return { ok: true };
}

export async function decidePunchFix(id: string, approve: boolean, note: string | null): Promise<Result> {
  const me = await member("manager");
  if (!me) return fail("Only Time & Attendance managers and administrators approve corrections.");
  if (!z.string().uuid().safeParse(id).success) return fail("Invalid request");
  const supabase = await createClient();
  const { error } = await supabase.rpc("ta_decide_punch_fix", { p_request: id, p_approve: approve, p_note: note?.slice(0, 300) || null });
  if (error) return fail(need0046(error.message));
  await queuePush();
  revalidatePath("/attendance", "layout");
  return { ok: true };
}

export async function cancelPunchFix(id: string): Promise<Result> {
  const me = await member();
  if (!me) return fail("You don't have Time & Attendance.");
  if (!z.string().uuid().safeParse(id).success) return fail("Invalid request");
  const supabase = await createClient();
  const { error } = await supabase.rpc("ta_cancel_punch_fix", { p_request: id });
  if (error) return fail(need0046(error.message));
  revalidatePath("/attendance", "layout");
  return { ok: true };
}
