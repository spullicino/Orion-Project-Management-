"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { requireActiveProfile } from "@/lib/auth/session";
import { sendCustomerEmail } from "@/lib/mail/send";
import { getModuleLevel } from "@/lib/modules";
import { rateLimit } from "@/lib/rate-limit";
import { attachmentPath, maltaToday, quoteEmail, quoteLinkUrl, sentPdfPath, shareMessage, type CustomerDoc, type Workflow } from "@/lib/quote-send";
import { renderQuotePdf } from "@/lib/quotes-server";
import { getSiteUrl } from "@/lib/site-url";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import {
  attachmentAddSchema,
  attachmentRemoveSchema,
  attachmentTicketSchema,
  attachmentUpdateSchema,
  backToDraftSchema,
  decideApprovalSchema,
  reminderSchema,
  requestApprovalSchema,
  revokeLinkSchema,
  sendQuoteSchema,
  shareQuoteSchema,
} from "@/lib/validation/quotes";

/**
 * Quotes, step 2 (database update 0081): approval, sending, the client's link, reminders and files.
 * The database decides every step (quote.approve / quote.send / pricing.view, no self-approval, locked
 * revisions, sending off until the company details and VAT are confirmed); these only give a clear message.
 * The service-role client is used only after the database has said yes, for the private "quotes" bucket.
 */
type Result<T = undefined> = { ok: true; data?: T } | { ok: false; error: string; conflict?: boolean };

const friendly = (msg: string) => {
  if (/does not exist|schema cache|Could not find the (table|function)/i.test(msg)) return "Run database update 0081 first.";
  if (/row-level security|permission denied/.test(msg)) return "You don't have access to do that.";
  return msg.replace(/^.*?ERROR:\s*/, "");
};
const fail = (e: { message: string; code?: string } | string): { ok: false; error: string; conflict?: boolean } =>
  typeof e === "string" ? { ok: false, error: friendly(e) } : { ok: false, error: friendly(e.message), conflict: e.code === "PT409" || undefined };
const firstIssue = (e: { issues: { message: string }[] }) => e.issues[0]?.message ?? "Please check";

/** Signed in, staff, with CRM (viewers may approve or send if granted — the database decides). */
async function crmUser() {
  const me = await requireActiveProfile();
  const level = await getModuleLevel(me, "crm");
  return level ? me : null;
}
const NO_CRM = "You don't have CRM access — ask an administrator (Admin → Modules).";

async function quoteOfRevision(supabase: Awaited<ReturnType<typeof createClient>>, revisionId: string) {
  const { data } = await supabase.from("quote_revisions").select("quote_id, rev").eq("id", revisionId).maybeSingle();
  return data as { quote_id: string; rev: string } | null;
}
function refresh(quoteId?: string | null) {
  revalidatePath("/crm/quotes");
  if (quoteId) revalidatePath(`/crm/quotes/${quoteId}`);
  revalidatePath("/inbox");
  revalidatePath("/work");
}

/** The approval / sending state again (after an autosave changed prices). Read-only. */
export async function quoteWorkflowNow(revisionId: string): Promise<Result<Workflow>> {
  if (!(await crmUser())) return fail(NO_CRM);
  if (!revokeLinkSchema.safeParse({ revision_id: revisionId }).success) return fail("That quote doesn't exist");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("quote_workflow", { p_revision: revisionId });
  if (error) return fail(error);
  return data ? { ok: true, data: data as Workflow } : fail("That quote doesn't exist");
}

export async function requestApproval(input: unknown): Promise<Result> {
  if (!(await crmUser())) return fail(NO_CRM);
  const p = requestApprovalSchema.safeParse(input);
  if (!p.success) return fail(firstIssue(p.error));
  const supabase = await createClient();
  const { error } = await supabase.rpc("quote_request_approval", { p_revision: p.data.revision_id, p_version: p.data.version, p_note: p.data.note || null });
  if (error) return fail(error);
  refresh((await quoteOfRevision(supabase, p.data.revision_id))?.quote_id);
  return { ok: true };
}

export async function decideApproval(input: unknown): Promise<Result> {
  if (!(await crmUser())) return fail(NO_CRM);
  const p = decideApprovalSchema.safeParse(input);
  if (!p.success) return fail(firstIssue(p.error));
  const supabase = await createClient();
  const { error } = await supabase.rpc("quote_decide_approval", { p_approval: p.data.approval_id, p_decision: p.data.decision, p_note: p.data.note || null });
  if (error) return fail(error);
  const { data } = await supabase.from("quote_approvals").select("quote_id").eq("id", p.data.approval_id).maybeSingle();
  refresh((data as { quote_id: string } | null)?.quote_id);
  return { ok: true };
}

export async function backToDraft(input: unknown): Promise<Result> {
  if (!(await crmUser())) return fail(NO_CRM);
  const p = backToDraftSchema.safeParse(input);
  if (!p.success) return fail(firstIssue(p.error));
  const supabase = await createClient();
  const { error } = await supabase.rpc("quote_back_to_draft", { p_revision: p.data.revision_id, p_note: p.data.note || null });
  if (error) return fail(error);
  refresh((await quoteOfRevision(supabase, p.data.revision_id))?.quote_id);
  return { ok: true };
}

type Sent = { url: string; message: string; emailed: boolean | null; emailError?: string; pdfHref: string };

/** Email the client (support@ through Gmail, or the app's SMTP) with the PDF attached. Recorded either way. */
async function emailIt(
  supabase: Awaited<ReturnType<typeof createClient>>,
  admin: ReturnType<typeof createAdminClient>,
  p: { sendId: string; to: string; ref: string; rev: string; title: string; message: string; url: string; pdf: Uint8Array; fileName: string },
) {
  let ok = false;
  let err: string | null = null;
  try {
    const mail = quoteEmail({ ref: p.ref, rev: p.rev, title: p.title, message: p.message, url: p.url });
    ok = await sendCustomerEmail(admin, { to: p.to, ...mail, attachments: [{ filename: p.fileName, content: Buffer.from(p.pdf), contentType: "application/pdf" }] }, "Orion Group");
    if (!ok) err = "Email isn't set up (connect support@ in Aftersales → Settings, or the SMTP settings) — copy the link instead";
  } catch (e) {
    err = e instanceof Error ? e.message.slice(0, 300) : "It didn't send";
  }
  await supabase.rpc("quote_send_email_result", { p_send: p.sendId, p_ok: ok, p_error: err });
  return { ok, err };
}

/**
 * Send a revision: the database checks it may go and gives the customer version; the PDF is made from exactly
 * that, stored with its SHA-256, and only then is the revision locked (same hash, or it refuses). Then the email.
 */
export async function sendQuote(input: unknown): Promise<Result<Sent>> {
  const me = await crmUser();
  if (!me) return fail(NO_CRM);
  const p = sendQuoteSchema.safeParse(input);
  if (!p.success) return fail(firstIssue(p.error));
  if (!(await rateLimit("quoteSend", me.id))) return fail("Too many quotes sent in the last hour — wait a little.");
  const v = p.data;
  const supabase = await createClient();
  const prep = await supabase.rpc("quote_send_prepare", { p_revision: v.revision_id });
  if (prep.error) return fail(prep.error);
  const pr = prep.data as { doc: CustomerDoc; hash: string; quote_id: string; rev: string; file_name: string };
  const site = await getSiteUrl();
  // Checked above by the database (quote.send, pricing.view, sending on, approved if needed): the private bucket.
  const admin = createAdminClient();
  const today = maltaToday(Date.now());
  const pdf = await renderQuotePdf(admin, pr.doc, { draft: false, issued: today, site });
  const path = sentPdfPath(pr.quote_id, pr.rev, pdf.sha256);
  const up = await admin.storage.from("quotes").upload(path, pdf.bytes, { contentType: "application/pdf", upsert: true });
  if (up.error) return fail("The PDF couldn't be stored — try again.");
  const commit = await supabase.rpc("quote_send_commit", {
    p_revision: v.revision_id,
    p_hash: pr.hash,
    p_pdf_path: path,
    p_pdf_sha256: pdf.sha256,
    p_pdf_bytes: pdf.bytes.byteLength,
    p_channel: v.channel,
    p_name: v.name || null,
    p_email: v.email || null,
    p_message: v.message || null,
    p_follow_up: v.follow_up ?? null,
  });
  if (commit.error) {
    await admin.storage.from("quotes").remove([path]);
    return fail(commit.error);
  }
  const res = commit.data as { send_id: string; token: string };
  const url = quoteLinkUrl(site, res.token);
  const message = v.message?.includes("{link}") ? v.message.replace("{link}", url) : v.message || shareMessage({ ref: pr.doc.quote.ref, rev: pr.rev, title: pr.doc.quote.title, contactName: v.name, validUntil: pr.doc.revision.valid_until, url, sender: me.first_name || null });
  let emailed: boolean | null = null;
  let emailError: string | undefined;
  if (v.channel === "email" && v.email) {
    const r = await emailIt(supabase, admin, { sendId: res.send_id, to: v.email, ref: pr.doc.quote.ref, rev: pr.rev, title: pr.doc.quote.title, message, url, pdf: pdf.bytes, fileName: pr.file_name });
    emailed = r.ok;
    emailError = r.err ?? undefined;
  }
  // No revalidatePath here: in a server action it refreshes the page being viewed (Next docs), which would
  // close the result with the link to copy. The dialog refreshes on Done; the lists are dynamic pages.
  return { ok: true, data: { url, message, emailed, emailError, pdfHref: `/api/quotes/pdf/${v.revision_id}` } };
}

/** Share a sent revision again (email, WhatsApp, copy link, download). Same PDF, same link. */
export async function shareQuote(input: unknown): Promise<Result<Sent>> {
  const me = await crmUser();
  if (!me) return fail(NO_CRM);
  const p = shareQuoteSchema.safeParse(input);
  if (!p.success) return fail(firstIssue(p.error));
  if (!(await rateLimit("quoteSend", me.id))) return fail("Too many quotes sent in the last hour — wait a little.");
  const v = p.data;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("quote_share", { p_revision: v.revision_id, p_channel: v.channel, p_name: v.name || null, p_email: v.email || null, p_message: v.message || null });
  if (error) return fail(error);
  const res = data as { send_id: string; token: string };
  const site = await getSiteUrl();
  const url = quoteLinkUrl(site, res.token);
  const sent = await supabase.rpc("quote_pdf_doc", { p_revision: v.revision_id });
  const sd = (sent.data ?? null) as { sent: boolean; doc: CustomerDoc; pdf_path?: string; file_name: string } | null;
  const ref = sd?.doc.quote.ref ?? "";
  const rev = sd?.doc.revision.rev ?? "";
  const title = sd?.doc.quote.title ?? "";
  const message = v.message?.includes("{link}") ? v.message.replace("{link}", url) : v.message || shareMessage({ ref, rev, title, contactName: v.name, validUntil: sd?.doc.revision.valid_until, url, sender: me.first_name || null });
  let emailed: boolean | null = null;
  let emailError: string | undefined;
  if (v.channel === "email" && v.email && sd?.pdf_path) {
    // Checked above (quote_share: quote.send + pricing.view): read the stored PDF exactly as sent.
    const admin = createAdminClient();
    const file = await admin.storage.from("quotes").download(sd.pdf_path);
    if (file.error || !file.data) return fail("The sent PDF couldn't be read — try again.");
    const r = await emailIt(supabase, admin, { sendId: res.send_id, to: v.email, ref, rev, title, message, url, pdf: new Uint8Array(await file.data.arrayBuffer()), fileName: sd.file_name });
    emailed = r.ok;
    emailError = r.err ?? undefined;
  }
  // No revalidatePath (see sendQuote).
  return { ok: true, data: { url, message, emailed, emailError, pdfHref: `/api/quotes/pdf/${v.revision_id}` } };
}

/** The link (to copy again), for people who may send. */
export async function quoteLink(revisionId: string): Promise<Result<{ url: string }>> {
  if (!(await crmUser())) return fail(NO_CRM);
  if (!revokeLinkSchema.safeParse({ revision_id: revisionId }).success) return fail("That quote doesn't exist");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("quote_link_token", { p_revision: revisionId });
  if (error) return fail(error);
  if (!data) return fail("There's no live link — share it again to make one.");
  return { ok: true, data: { url: quoteLinkUrl(await getSiteUrl(), data) } };
}

export async function revokeQuoteLink(input: unknown): Promise<Result> {
  if (!(await crmUser())) return fail(NO_CRM);
  const p = revokeLinkSchema.safeParse(input);
  if (!p.success) return fail(firstIssue(p.error));
  const supabase = await createClient();
  const { error } = await supabase.rpc("quote_link_revoke", { p_revision: p.data.revision_id });
  if (error) return fail(error);
  refresh((await quoteOfRevision(supabase, p.data.revision_id))?.quote_id);
  return { ok: true };
}

export async function recordReminder(input: unknown): Promise<Result> {
  if (!(await crmUser())) return fail(NO_CRM);
  const p = reminderSchema.safeParse(input);
  if (!p.success) return fail(firstIssue(p.error));
  const supabase = await createClient();
  const { error } = await supabase.rpc("quote_record_reminder", { p_quote: p.data.quote_id, p_channel: p.data.channel, p_note: p.data.note || null });
  if (error) return fail(error);
  refresh(p.data.quote_id);
  revalidatePath("/home");
  return { ok: true };
}

// ------------------------------------------------------------------ Attachments
/** A one-time upload link for a file on a draft revision (the bucket's rule checks this person may change the quote). */
export async function attachmentUploadTicket(input: unknown): Promise<Result<{ path: string; token: string }>> {
  const me = await crmUser();
  if (!me) return fail(NO_CRM);
  const p = attachmentTicketSchema.safeParse(input);
  if (!p.success) return fail(firstIssue(p.error));
  if (!(await rateLimit("upload", me.id))) return fail("Too many uploads — wait a little.");
  const supabase = await createClient();
  const q = await quoteOfRevision(supabase, p.data.revision_id);
  if (!q) return fail("That quote doesn't exist");
  const { data: w } = await supabase.rpc("quote_workflow", { p_revision: p.data.revision_id });
  const wf = w as { status: string } | null;
  if (!wf || wf.status !== "draft") return fail("Files can be added to a draft revision only");
  const path = attachmentPath(q.quote_id, randomUUID(), p.data.name);
  const { data, error } = await supabase.storage.from("quotes").createSignedUploadUrl(path);
  if (error || !data) return fail("You can't add files to this quote.");
  return { ok: true, data: { path: data.path, token: data.token } };
}

export async function addAttachment(input: unknown): Promise<Result<{ id: string }>> {
  if (!(await crmUser())) return fail(NO_CRM);
  const p = attachmentAddSchema.safeParse(input);
  if (!p.success) return fail(firstIssue(p.error));
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("quote_attachment_add", {
    p_revision: p.data.revision_id,
    p_path: p.data.path,
    p_name: p.data.name,
    p_kind: p.data.kind,
    p_size: p.data.size ?? null,
    p_visible: p.data.visible,
  });
  if (error) return fail(error);
  refresh((await quoteOfRevision(supabase, p.data.revision_id))?.quote_id);
  return { ok: true, data: { id: data as string } };
}

export async function updateAttachment(input: unknown): Promise<Result> {
  if (!(await crmUser())) return fail(NO_CRM);
  const p = attachmentUpdateSchema.safeParse(input);
  if (!p.success) return fail(firstIssue(p.error));
  const supabase = await createClient();
  const { error } = await supabase.rpc("quote_attachment_update", { p_file: p.data.id, p_visible: p.data.visible, p_kind: p.data.kind ?? null });
  if (error) return fail(error);
  revalidatePath("/crm/quotes", "layout");
  return { ok: true };
}

export async function removeAttachment(input: unknown): Promise<Result> {
  if (!(await crmUser())) return fail(NO_CRM);
  const p = attachmentRemoveSchema.safeParse(input);
  if (!p.success) return fail(firstIssue(p.error));
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("quote_attachment_remove", { p_file: p.data.id });
  if (error) return fail(error);
  // The database removed the row (it checked this person may change the quote) and says whether the stored
  // file is still used by another revision; only an unused one is deleted.
  if (data) await createAdminClient().storage.from("quotes").remove([data]);
  revalidatePath("/crm/quotes", "layout");
  return { ok: true };
}
