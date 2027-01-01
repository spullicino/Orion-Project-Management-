"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { Result } from "@/app/(app)/projects/actions";
import { ticketRef } from "@/lib/aftersales";
import { hasRole } from "@/lib/auth/roles";
import { getCurrentProfile } from "@/lib/auth/session";
import { sendVisitReport } from "@/lib/mail/outbound";
import { getModuleLevel } from "@/lib/modules";
import { getSiteUrl } from "@/lib/site-url";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { fullName } from "@/lib/utils";
import { addRemoteTimeSchema, finishRemoteSchema, remoteDetailsSchema, signVisitSchema, visitActionSchema, visitMaterialSchema } from "@/lib/validation/aftersales";
import { buildVisitReport, type VisitReportData } from "@/lib/visit-report";

const fail = (error: string): Result<never> => ({ ok: false, error });
const uuid = z.string().uuid();
const need0048 = (m: string) =>
  /mode|remote_|as_visit_add_time|as_visit_remove_time|as_finish_remote_visit|manual/.test(m) && /does not exist|schema cache|Could not find/.test(m)
    ? "Run database update 0063 first (remote support)."
    : /does not exist|schema cache/.test(m) && /as_visit|function|relation/.test(m)
    ? "Run database update 0048 first."
    : /row-level security|permission denied/.test(m)
      ? "You can't change this visit (it may be signed already)."
      : m;

/** Aftersales + Technician, Manager or Administrator. */
async function worker() {
  const me = await getCurrentProfile();
  if (!me || me.status !== "active" || !hasRole(me.role, "technician")) return null;
  return (await getModuleLevel(me, "aftersales")) ? me : null;
}
const NOT_ALLOWED = "Only technicians, managers and administrators with Aftersales work on visits.";
/** Sign-in expired: the phone keeps the change and sends it after signing in again (Sync Centre). */
const signedOut = async () => !(await getCurrentProfile());

async function refreshTicket(ticketId: string) {
  const supabase = await createClient();
  const { data } = await supabase.from("as_tickets").select("number").eq("id", ticketId).maybeSingle();
  if (data) revalidatePath(`/aftersales/tickets/${data.number}`, "layout");
}

/** A new visit on a ticket (the phone chooses the id, so sending it twice is harmless). */
export async function createVisit(input: { id: string; ticket_id: string; mode?: "onsite" | "remote" }): Promise<Result<{ id: string }>> {
  const me = await worker();
  if (!me) return fail(NOT_ALLOWED);
  if (!uuid.safeParse(input.id).success || !uuid.safeParse(input.ticket_id).success) return fail("Invalid visit");
  const remote = input.mode === "remote";
  const supabase = await createClient();
  const { data: existing } = await supabase.from("as_visits").select("id").eq("id", input.id).maybeSingle();
  if (!existing) {
    // On-site visits leave the type out, so they still work before database update 0063.
    const { error } = await supabase.from("as_visits").insert({ id: input.id, ticket_id: input.ticket_id, created_by: me.id, ...(remote ? { mode: "remote" as const } : {}) });
    if (error) return fail(need0048(error.message));
  }
  await refreshTicket(input.ticket_id);
  return { ok: true, data: { id: input.id } };
}

export async function visitAction(raw: unknown): Promise<Result> {
  if (await signedOut()) return fail("SIGNED_OUT");
  const me = await worker();
  if (!me) return fail(NOT_ALLOWED);
  const parsed = visitActionSchema.safeParse(raw);
  if (!parsed.success) return fail("Invalid action");
  const v = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc("as_visit_action", { p_visit: v.visit_id, p_action: v.action, p_at: v.at, p_lat: v.lat, p_lng: v.lng, p_client_ref: v.client_ref });
  if (error) return fail(need0048(error.message));
  return { ok: true };
}

export async function saveWorkDone(visitId: string, text: string): Promise<Result> {
  if (await signedOut()) return fail("SIGNED_OUT");
  const me = await worker();
  if (!me) return fail(NOT_ALLOWED);
  if (!uuid.safeParse(visitId).success || typeof text !== "string" || text.length > 8000) return fail("Too long");
  const supabase = await createClient();
  const { data, error } = await supabase.from("as_visits").update({ work_done: text.trim() || null }).eq("id", visitId).select("id");
  if (error) return fail(need0048(error.message));
  if (!data?.length) return fail("This visit is signed and locked.");
  return { ok: true };
}

export async function saveMaterial(raw: unknown): Promise<Result> {
  if (await signedOut()) return fail("SIGNED_OUT");
  const me = await worker();
  if (!me) return fail(NOT_ALLOWED);
  const parsed = visitMaterialSchema.safeParse(raw);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the material");
  const supabase = await createClient();
  const { error } = await supabase.from("as_visit_materials").upsert({ ...parsed.data, unit: parsed.data.unit || null, position: Date.now() % 2_000_000_000 }, { onConflict: "id" });
  if (error) return fail(need0048(error.message));
  return { ok: true };
}

export async function removeMaterial(id: string): Promise<Result> {
  if (await signedOut()) return fail("SIGNED_OUT");
  const me = await worker();
  if (!me) return fail(NOT_ALLOWED);
  if (!uuid.safeParse(id).success) return fail("Invalid material");
  const supabase = await createClient();
  const { error } = await supabase.from("as_visit_materials").delete().eq("id", id);
  if (error) return fail(need0048(error.message));
  return { ok: true };
}

const fromDataUrl = (url: string) => {
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(url);
  return m ? Buffer.from(m[1], "base64") : null;
};

/** Remote support: how it was given, and a reference (session ID, number called…). */
export async function saveRemoteDetails(raw: unknown): Promise<Result> {
  const me = await worker();
  if (!me) return fail(NOT_ALLOWED);
  const parsed = remoteDetailsSchema.safeParse(raw);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the details");
  const v = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("as_visits")
    .update({ remote_method: v.remote_method, remote_ref: v.remote_ref || null })
    .eq("id", v.visit_id)
    .select("id");
  if (error) return fail(need0048(error.message));
  if (!data?.length) return fail("This visit is finished and locked.");
  return { ok: true };
}

/** Remote support: time added afterwards (a start and an end). */
export async function addRemoteTime(raw: unknown): Promise<Result<{ id: string }>> {
  const me = await worker();
  if (!me) return fail(NOT_ALLOWED);
  const parsed = addRemoteTimeSchema.safeParse(raw);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the times");
  const v = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("as_visit_add_time", { p_visit: v.visit_id, p_start: v.start, p_end: v.end, p_client_ref: v.client_ref });
  if (error) return fail(need0048(error.message));
  return { ok: true, data: { id: data as string } };
}

/** Take back time you added afterwards (open visits). */
export async function removeRemoteTime(logId: string): Promise<Result> {
  const me = await worker();
  if (!me) return fail(NOT_ALLOWED);
  if (!uuid.safeParse(logId).success) return fail("Invalid time");
  const supabase = await createClient();
  const { error } = await supabase.rpc("as_visit_remove_time", { p_log: logId });
  if (error) return fail(need0048(error.message));
  return { ok: true };
}

/** Remote support: Confirm & finish (no signatures). Locks it, makes the report and emails it (unless unticked). */
export async function finishRemoteVisit(raw: unknown): Promise<Result<{ emailedTo: string | null; emailError: string | null; emailed: boolean }>> {
  const me = await worker();
  if (!me) return fail(NOT_ALLOWED);
  const parsed = finishRemoteSchema.safeParse(raw);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the details");
  const f = parsed.data;
  const supabase = await createClient();
  const { data: v } = await supabase.from("as_visits").select("id, ticket_id").eq("id", f.visit_id).maybeSingle();
  if (!v) return fail("Visit not found");
  const { error } = await supabase.rpc("as_finish_remote_visit", { p_visit: v.id, p_confirmed_by: f.confirmed_by || null });
  if (error) return fail(need0048(error.message));
  const done = await finalizeReport(v.id, me.id, f.email);
  await refreshTicket(v.ticket_id);
  return { ok: true, data: { emailedTo: done.emailedTo, emailError: done.emailError, emailed: f.email } };
}

/** Customer and technician sign: the visit locks, then the report is made and emailed. */
export async function signVisit(raw: unknown): Promise<Result<{ emailedTo: string | null; emailError: string | null }>> {
  const me = await worker();
  if (!me) return fail(NOT_ALLOWED);
  const parsed = signVisitSchema.safeParse(raw);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the signatures");
  const s = parsed.data;
  const supabase = await createClient();
  const { data: v, error: readErr } = await supabase.from("as_visits").select("id, ticket_id, version, status").eq("id", s.visit_id).maybeSingle();
  if (readErr) return fail(need0048(readErr.message));
  if (!v) return fail("Visit not found");
  if (v.status !== "open") return fail("This visit is already signed.");

  const prefix = `tickets/${v.ticket_id}/visits/${v.id}`;
  const upload = async (who: string, dataUrl: string | null) => {
    if (!dataUrl) return null;
    const png = fromDataUrl(dataUrl);
    if (!png || png.length > 300_000) throw new Error("The signature couldn't be read — please sign again.");
    const p = `${prefix}/${who}-signature-v${v.version}-${crypto.randomUUID().slice(0, 8)}.png`;
    const { error } = await supabase.storage.from("aftersales").upload(p, png, { contentType: "image/png" });
    if (error) throw new Error("Couldn't save the signature. Check your signal and try again.");
    return p;
  };
  let customerPath: string | null = null;
  let techPath: string;
  try {
    customerPath = s.absent_reason ? null : await upload("customer", s.customer_signature);
    techPath = (await upload("technician", s.technician_signature))!;
  } catch (e) {
    return fail((e as Error).message);
  }
  const { error } = await supabase.rpc("as_sign_visit", {
    p_visit: v.id,
    p_customer_name: s.customer_name,
    p_customer_signature: customerPath,
    p_absent_reason: s.absent_reason,
    p_technician_signature: techPath,
    p_lat: s.lat,
    p_lng: s.lng,
  });
  if (error) return fail(need0048(error.message));

  const done = await finalizeReport(v.id, me.id, true);
  await refreshTicket(v.ticket_id);
  return { ok: true, data: { emailedTo: done.emailedTo, emailError: done.emailError } };
}

/** Managers: reopen a signed visit (with a reason). Signing again makes a new version. */
export async function reopenVisit(visitId: string, reason: string): Promise<Result> {
  const me = await worker();
  if (!me) return fail(NOT_ALLOWED);
  if (!uuid.safeParse(visitId).success) return fail("Invalid visit");
  const supabase = await createClient();
  const { data: v } = await supabase.from("as_visits").select("ticket_id").eq("id", visitId).maybeSingle();
  const { error } = await supabase.rpc("as_reopen_visit", { p_visit: visitId, p_reason: reason });
  if (error) return fail(need0048(error.message));
  if (v) await refreshTicket(v.ticket_id);
  return { ok: true };
}

/** Email the report again (or make it if it's missing). */
export async function resendVisitReport(visitId: string): Promise<Result<{ emailedTo: string | null; emailError: string | null }>> {
  const me = await worker();
  if (!me) return fail(NOT_ALLOWED);
  if (!uuid.safeParse(visitId).success) return fail("Invalid visit");
  const supabase = await createClient();
  const { data: v } = await supabase.from("as_visits").select("id, ticket_id, status").eq("id", visitId).maybeSingle();
  if (!v) return fail("Visit not found");
  if (v.status !== "signed") return fail("Sign the visit first.");
  const done = await finalizeReport(v.id, me.id, true);
  await refreshTicket(v.ticket_id);
  return { ok: true, data: { emailedTo: done.emailedTo, emailError: done.emailError } };
}

/**
 * Makes the PDF service report for a signed visit (if it isn't made yet for this version),
 * keeps it with the ticket's files — so the client portal shows it — and emails it.
 * Runs with the server's key, only after the caller's own access was checked.
 */
async function finalizeReport(visitId: string, actorId: string, email: boolean): Promise<{ emailedTo: string | null; emailError: string | null }> {
  const admin = createAdminClient();
  const { data: v } = await admin.from("as_visits").select("*").eq("id", visitId).maybeSingle();
  if (!v || v.status !== "signed") return { emailedTo: null, emailError: "Not signed" };
  const { data: t } = await admin.from("as_tickets").select("id, number, subject, customer_id, contact_id, site_id").eq("id", v.ticket_id).maybeSingle();
  if (!t) return { emailedTo: null, emailError: "Ticket not found" };
  const ref = ticketRef(t.number);
  const remote = v.mode === "remote";
  const fileName = `${ref} visit ${v.number}${v.version > 1 ? ` v${v.version}` : ""} ${remote ? "remote support" : "service"} report.pdf`;

  let pdf: Buffer | null = null;
  let fileId = v.report_file_id;
  if (!fileId) {
    const [customer, contact, site, people, logs, materials, photos] = await Promise.all([
      t.customer_id ? admin.from("as_customers").select("name").eq("id", t.customer_id).maybeSingle().then((r) => r.data?.name ?? null) : null,
      t.contact_id ? admin.from("as_contacts").select("name").eq("id", t.contact_id).maybeSingle().then((r) => r.data?.name ?? null) : null,
      t.site_id ? admin.from("as_sites").select("name, address").eq("id", t.site_id).maybeSingle().then((r) => r.data) : null,
      admin.from("as_visit_people").select("user_id").eq("visit_id", v.id).then((r) => r.data ?? []),
      admin
        .from("as_visit_logs")
        .select("*")
        .eq("visit_id", v.id)
        .order("started_at")
        .then((r) => r.data ?? []),
      admin.from("as_visit_materials").select("description, quantity, unit").eq("visit_id", v.id).order("position").order("created_at").then((r) => r.data ?? []),
      admin
        .from("as_files")
        .select("storage_path, mime_type, file_role, created_at")
        .eq("visit_id", v.id)
        .in("file_role", ["photo_before", "photo_after", "photo"])
        .order("created_at")
        .limit(8)
        .then((r) => r.data ?? []),
    ]);
    const ids = [...new Set([...people.map((p) => p.user_id), ...logs.map((l) => l.user_id), v.technician_signed_by].filter(Boolean) as string[])];
    const { data: profiles } = ids.length ? await admin.from("profiles").select("id, first_name, last_name, email").in("id", ids) : { data: [] };
    const name = (id: string | null) => {
      const p = (profiles ?? []).find((x) => x.id === id);
      return p ? fullName(p) : "Technician";
    };
    const download = async (p: string | null) => {
      if (!p) return null;
      const { data } = await admin.storage.from("aftersales").download(p);
      return data ? new Uint8Array(await data.arrayBuffer()) : null;
    };
    const photoData: VisitReportData["photos"] = [];
    for (const f of photos) {
      const type = f.mime_type === "image/png" ? "PNG" : f.mime_type === "image/jpeg" ? "JPEG" : null;
      if (!type) continue;
      const data = await download(f.storage_path);
      if (data) photoData.push({ label: f.file_role === "photo_before" ? "Before" : f.file_role === "photo_after" ? "After" : "Photo", data, type });
    }
    // The logo, from the site itself (files in public/ aren't always on the server's disk).
    const logo = await fetch(`${await getSiteUrl()}/brand/orion-logo.png`, { signal: AbortSignal.timeout(5000) })
      .then(async (r) => (r.ok ? new Uint8Array(await r.arrayBuffer()) : null))
      .catch(() => null);
    pdf = await buildVisitReport({
      logo,
      ref,
      visitNumber: v.number,
      version: v.version,
      subject: t.subject,
      customer,
      contact,
      site: site?.name ?? null,
      address: site?.address ?? null,
      technicians: ids.filter((id) => logs.some((l) => l.user_id === id) || id === v.technician_signed_by).map(name),
      logs: logs.map((l) => ({ who: name(l.user_id), kind: l.kind, start: l.started_at, end: l.ended_at, manual: !!l.manual })),
      remote: remote ? { method: v.remote_method ?? null, ref: v.remote_ref ?? null } : null,
      workDone: v.work_done ?? "",
      materials: materials.map((m) => ({ description: m.description, quantity: Number(m.quantity), unit: m.unit })),
      photos: photoData,
      customerName: v.customer_name,
      customerSignature: await download(v.customer_signature_path),
      absentReason: v.customer_absent_reason,
      technicianName: name(v.technician_signed_by),
      technicianSignature: await download(v.technician_signature_path),
      signedAt: v.signed_at ?? new Date().toISOString(),
      location: v.sign_lat != null && v.sign_lng != null ? { lat: v.sign_lat, lng: v.sign_lng } : null,
    });
    const id = crypto.randomUUID();
    const storagePath = `tickets/${t.id}/visits/${v.id}/report-v${v.version}-${id.slice(0, 8)}.pdf`;
    const up = await admin.storage.from("aftersales").upload(storagePath, pdf, { contentType: "application/pdf", upsert: true });
    if (up.error) return { emailedTo: null, emailError: "Couldn't save the report" };
    await admin.from("as_files").insert({
      id,
      ticket_id: t.id,
      storage_path: storagePath,
      file_name: fileName,
      mime_type: "application/pdf",
      size_bytes: pdf.length,
      uploaded_by: actorId,
      visit_id: v.id,
      file_role: "report",
    });
    await admin.from("as_visits").update({ report_file_id: id }).eq("id", v.id);
    fileId = id;
  }
  if (!email) return { emailedTo: null, emailError: null };
  if (!pdf) {
    const { data: f } = await admin.from("as_files").select("storage_path").eq("id", fileId!).maybeSingle();
    const { data } = f ? await admin.storage.from("aftersales").download(f.storage_path) : { data: null };
    if (!data) return { emailedTo: null, emailError: "Report file not found" };
    pdf = Buffer.from(await data.arrayBuffer());
  }
  const sent = await sendVisitReport(admin, { ticketId: t.id, visitNumber: v.number, pdf, fileName, actorId, remote });
  await admin
    .from("as_visits")
    .update(sent.ok ? { emailed_at: new Date().toISOString(), email_to: sent.to, email_error: null } : { email_error: sent.error.slice(0, 500) })
    .eq("id", v.id);
  return sent.ok ? { emailedTo: sent.to, emailError: null } : { emailedTo: null, emailError: sent.error };
}
