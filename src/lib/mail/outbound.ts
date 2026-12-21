import "server-only";
import { randomUUID } from "node:crypto";
import MailComposer from "nodemailer/lib/mail-composer";
import { ticketRef } from "@/lib/aftersales";
import type { createAdminClient } from "@/lib/supabase/admin";
import { gmailFor, type GmailApi } from "./gmail";
import { fillTemplate, greetingName, replySubject } from "./rules";

type Admin = ReturnType<typeof createAdminClient>;
type Attachment = { filename: string; content: Buffer; contentType?: string };

/** The email address to answer: the ticket's contact, else whoever last wrote. */
async function recipient(admin: Admin, ticket: { id: string; contact_id: string | null }) {
  if (ticket.contact_id) {
    const { data } = await admin.from("as_contacts").select("email, name").eq("id", ticket.contact_id).maybeSingle();
    if (data?.email) return { email: data.email, name: data.name || null };
  }
  const { data: last } = await admin
    .from("as_messages")
    .select("from_email, from_name")
    .eq("ticket_id", ticket.id)
    .eq("kind", "customer")
    .not("from_email", "is", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return last?.from_email ? { email: last.from_email, name: last.from_name } : null;
}

/** In-Reply-To / References: so the customer's mail program shows one conversation. */
async function threadHeaders(admin: Admin, ticketId: string) {
  const { data } = await admin
    .from("as_messages")
    .select("email_message_id")
    .eq("ticket_id", ticketId)
    .not("email_message_id", "is", null)
    .order("created_at", { ascending: true })
    .limit(30);
  const ids = (data ?? []).map((m) => m.email_message_id!).filter(Boolean);
  return { inReplyTo: ids.at(-1), references: ids.length ? ids : undefined };
}

async function compose(opts: {
  from: string;
  to: { email: string; name: string | null };
  subject: string;
  text: string;
  messageId: string;
  inReplyTo?: string;
  references?: string[];
  attachments?: Attachment[];
}): Promise<Buffer> {
  const mail = new MailComposer({
    from: { name: "Orion Group Aftersales", address: opts.from },
    to: opts.to.name ? { name: opts.to.name, address: opts.to.email } : opts.to.email,
    subject: opts.subject,
    text: opts.text,
    messageId: opts.messageId,
    inReplyTo: opts.inReplyTo,
    references: opts.references,
    attachments: opts.attachments,
  });
  return mail.compile().build();
}

const newMessageId = (mailbox: string) => `<${randomUUID()}@${mailbox.split("@")[1] ?? "oriongroup.com.mt"}>`;

/**
 * Emails a reply written in the app to the customer, from support@, in the same
 * Gmail conversation, with the files attached to it. Records the result on the message.
 */
export async function sendTicketReply(admin: Admin, messageId: string): Promise<{ ok: true; to: string } | { ok: false; error: string }> {
  const { data: m } = await admin.from("as_messages").select("id, ticket_id, kind, body").eq("id", messageId).maybeSingle();
  if (!m || m.kind !== "reply") return { ok: false, error: "Reply not found" };
  const fail = async (error: string) => {
    await admin.from("as_messages").update({ email_status: "failed", email_error: error.slice(0, 500) }).eq("id", m.id);
    return { ok: false as const, error };
  };
  const { data: t } = await admin.from("as_tickets").select("id, number, subject, contact_id, gmail_thread_id").eq("id", m.ticket_id).maybeSingle();
  if (!t) return fail("Ticket not found");
  try {
    const g = await gmailFor(admin);
    if (!g?.settings.mailbox) return fail("Gmail isn't connected (Aftersales → Settings).");
    const to = await recipient(admin, t);
    if (!to) return fail("This ticket has no customer email address — add a contact with an email.");

    const { data: files } = await admin.from("as_files").select("storage_path, file_name, mime_type").eq("message_id", m.id);
    const attachments: Attachment[] = [];
    for (const f of files ?? []) {
      const { data } = await admin.storage.from("aftersales").download(f.storage_path);
      if (data) attachments.push({ filename: f.file_name, content: Buffer.from(await data.arrayBuffer()), contentType: f.mime_type ?? undefined });
    }
    const id = newMessageId(g.settings.mailbox);
    const headers = await threadHeaders(admin, t.id);
    const signature = g.settings.signature?.trim();
    const raw = await compose({
      from: g.settings.mailbox,
      to,
      subject: replySubject(ticketRef(t.number), t.subject),
      text: `${m.body}${signature ? `\n\n${signature}` : ""}`,
      messageId: id,
      ...headers,
      attachments,
    });
    const sent = await g.api.send(raw, t.gmail_thread_id);
    await admin.from("as_messages").update({ email_status: "sent", email_message_id: id, email_to: to.email, email_error: null }).eq("id", m.id);
    if (!t.gmail_thread_id) await admin.from("as_tickets").update({ gmail_thread_id: sent.threadId }).eq("id", t.id);
    return { ok: true, to: to.email };
  } catch (e) {
    return fail((e as Error).message);
  }
}

/** "We've received your request — OGT-1234", in the customer's own conversation. Noted in the ticket's history. */
export async function sendAcknowledgement(
  admin: Admin,
  api: GmailApi,
  s: { mailbox: string; ack_text: string; signature: string; portal?: string },
  t: { id: string; number: number; subject: string; gmail_thread_id: string | null },
  to: { email: string; name: string | null },
  replyTo: string | null,
) {
  const ref = ticketRef(t.number);
  const id = newMessageId(s.mailbox);
  const text = `${fillTemplate(s.ack_text, { ticket: ref, name: to.name ?? "", portal: s.portal })}${s.signature?.trim() ? `\n\n${s.signature.trim()}` : ""}`;
  const raw = await compose({
    from: s.mailbox,
    to,
    subject: replySubject(ref, t.subject),
    text,
    messageId: id,
    inReplyTo: replyTo ?? undefined,
    references: replyTo ? [replyTo] : undefined,
  });
  await api.send(raw, t.gmail_thread_id);
  await admin.from("as_messages").insert({ ticket_id: t.id, kind: "event", author_id: null, body: `Automatic reply sent to ${to.email}`, email_message_id: id, email_status: "sent", email_to: to.email });
}

/**
 * Emails a signed job visit's service report (PDF) to the customer, in the ticket's
 * Gmail conversation, and notes it in the ticket's history.
 */
export async function sendVisitReport(
  admin: Admin,
  opts: { ticketId: string; visitNumber: number; pdf: Buffer; fileName: string; actorId: string; remote?: boolean },
): Promise<{ ok: true; to: string } | { ok: false; error: string }> {
  const { data: t } = await admin.from("as_tickets").select("id, number, subject, contact_id, gmail_thread_id").eq("id", opts.ticketId).maybeSingle();
  if (!t) return { ok: false, error: "Ticket not found" };
  try {
    const g = await gmailFor(admin);
    if (!g?.settings.mailbox) return { ok: false, error: "Gmail isn't connected (Aftersales → Settings)." };
    const to = await recipient(admin, t);
    if (!to) return { ok: false, error: "This ticket has no customer email address — add a contact with an email." };
    const id = newMessageId(g.settings.mailbox);
    const headers = await threadHeaders(admin, t.id);
    const signature = g.settings.signature?.trim();
    const ref = ticketRef(t.number);
    const raw = await compose({
      from: g.settings.mailbox,
      to,
      subject: replySubject(ref, `${opts.remote ? "Remote support report" : "Service report"} – visit ${opts.visitNumber}`),
      text: opts.remote
        ? `Dear ${greetingName(to.name, to.email) ?? "customer"},\n\nPlease find attached the report for the remote support we gave you (${ref}), with the time spent and the work done.\n\nThank you.${signature ? `\n\n${signature}` : ""}`
        : `Dear ${greetingName(to.name, to.email) ?? "customer"},\n\nPlease find attached the service report for our visit (${ref}, visit ${opts.visitNumber}), as signed on site.\n\nThank you.${signature ? `\n\n${signature}` : ""}`,
      messageId: id,
      ...headers,
      attachments: [{ filename: opts.fileName, content: opts.pdf, contentType: "application/pdf" }],
    });
    const sent = await g.api.send(raw, t.gmail_thread_id);
    await admin.from("as_messages").insert({
      ticket_id: t.id,
      kind: "event",
      author_id: opts.actorId,
      body: `${opts.remote ? "Remote support report" : "Service report"} for visit ${opts.visitNumber} emailed to ${to.email}`,
      email_message_id: id,
      email_status: "sent",
    });
    if (!t.gmail_thread_id) await admin.from("as_tickets").update({ gmail_thread_id: sent.threadId }).eq("id", t.id);
    return { ok: true, to: to.email };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

const NEED_0059 = "database update 0059 hasn't been run yet (Supabase → SQL Editor).";
/** Skips that are normal and not worth telling anyone about. */
export const QUIET = { notResolved: "not resolved", already: "already emailed" } as const;

export type ResolvedEmailResult = { ok: true; to: string } | { ok: false; error: string } | { ok: "skipped"; reason: string };

/**
 * "Your ticket OGT-1234 has been closed": emailed to the customer when the ticket is
 * resolved, from support@ in the same conversation. Once per resolution (resolved_emailed_at),
 * and only when switched on in Aftersales → Settings. Noted in the ticket's history.
 */
export async function sendResolvedEmail(admin: Admin, ticketId: string, actorId: string | null, customText?: string | null): Promise<ResolvedEmailResult> {
  const { data: t, error: readError } = await admin
    .from("as_tickets")
    .select("id, number, subject, status, contact_id, gmail_thread_id, resolved_at, resolved_emailed_at")
    .eq("id", ticketId)
    .maybeSingle();
  if (readError) return { ok: "skipped", reason: /resolved_emailed_at|does not exist|schema cache/.test(readError.message) ? NEED_0059 : readError.message };
  if (!t || t.status !== "resolved") return { ok: "skipped", reason: QUIET.notResolved };
  if (t.resolved_emailed_at && t.resolved_at && t.resolved_emailed_at >= t.resolved_at) return { ok: "skipped", reason: QUIET.already };
  let g: Awaited<ReturnType<typeof gmailFor>>;
  try {
    g = await gmailFor(admin);
  } catch (e) {
    return { ok: false, error: `Gmail couldn't be reached — ${(e as Error).message}. Check Aftersales → Settings.` };
  }
  if (!g?.settings.mailbox) return { ok: "skipped", reason: "Gmail isn't connected (Aftersales → Settings)." };
  if (typeof g.settings.auto_resolved !== "boolean") return { ok: "skipped", reason: NEED_0059 };
  if (!g.settings.auto_resolved) return { ok: "skipped", reason: "it's switched off in Aftersales → Settings." };
  const to = await recipient(admin, t);
  if (!to) return { ok: "skipped", reason: "this ticket has no customer email address — add a contact with an email." };

  // Claim it, so two clicks (or two people) can't send it twice.
  const claim = admin.from("as_tickets").update({ resolved_emailed_at: new Date().toISOString() }).eq("id", t.id);
  const { data: claimed } = await (t.resolved_emailed_at ? claim.eq("resolved_emailed_at", t.resolved_emailed_at) : claim.is("resolved_emailed_at", null)).select("id");
  if (!claimed?.length) return { ok: "skipped", reason: QUIET.already };

  const ref = ticketRef(t.number);
  try {
    const id = newMessageId(g.settings.mailbox);
    const headers = await threadHeaders(admin, t.id);
    const signature = g.settings.signature?.trim();
    // The text as edited in the Mark as resolved box, else the template from Aftersales → Settings.
    const text = customText?.trim() || fillTemplate(g.settings.resolved_text, { ticket: ref, name: greetingName(to.name, to.email) ?? "customer", subject: t.subject });
    const raw = await compose({
      from: g.settings.mailbox,
      to,
      subject: replySubject(ref, t.subject),
      text: `${text}${signature ? `\n\n${signature}` : ""}`,
      messageId: id,
      ...headers,
    });
    const sent = await g.api.send(raw, t.gmail_thread_id);
    await admin.from("as_messages").insert({ ticket_id: t.id, kind: "event", author_id: actorId, body: `Closing email sent to ${to.email}`, email_message_id: id, email_status: "sent", email_to: to.email });
    if (!t.gmail_thread_id) await admin.from("as_tickets").update({ gmail_thread_id: sent.threadId }).eq("id", t.id);
    return { ok: true, to: to.email };
  } catch (e) {
    const error = (e as Error).message;
    await admin.from("as_tickets").update({ resolved_emailed_at: t.resolved_emailed_at }).eq("id", t.id);
    await admin.from("as_messages").insert({ ticket_id: t.id, kind: "event", author_id: actorId, body: `Closing email not sent to ${to.email}: ${error}`.slice(0, 1000), email_status: "failed", email_to: to.email, email_error: error.slice(0, 500) });
    return { ok: false, error };
  }
}

/** "Tuesday 22 December 2026, 09:00–11:00" on the Malta clock. */
function visitWhen(startsAt: string, endsAt: string) {
  const tz = { timeZone: "Europe/Malta" } as const;
  const day = new Intl.DateTimeFormat("en-GB", { ...tz, weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(new Date(startsAt));
  const t = (iso: string) => new Intl.DateTimeFormat("en-GB", { ...tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));
  return `${day}, ${t(startsAt)}–${t(endsAt)}`;
}

/**
 * Tells the customer when we're coming (or that the time has changed): from support@,
 * in the ticket's conversation when there is a ticket, and noted in its history.
 * A maintenance booking with no job yet goes to the customer's first contact with an email.
 * The result is kept on the booking.
 */
export async function sendBookingEmail(admin: Admin, bookingId: string, kind: "booked" | "moved", actorId: string): Promise<{ ok: true; to: string } | { ok: false; error: string }> {
  const { data: b } = await admin.from("as_bookings").select("id, ticket_id, plan_id, starts_at, ends_at, mode").eq("id", bookingId).maybeSingle();
  if (!b) return { ok: false, error: "Booking not found" };
  const record = async (res: { ok: true; to: string } | { ok: false; error: string }) => {
    await admin
      .from("as_bookings")
      .update(res.ok ? { customer_emailed_at: new Date().toISOString(), email_to: res.to, email_error: null } : { email_error: res.error.slice(0, 500) })
      .eq("id", b.id);
    return res;
  };
  try {
    const g = await gmailFor(admin);
    if (!g?.settings.mailbox) return record({ ok: false, error: "Gmail isn't connected (Aftersales → Settings)." });
    const signature = g.settings.signature?.trim();
    const what = b.mode === "remote" ? "remote support session" : "visit";
    const when = visitWhen(b.starts_at, b.ends_at);
    const body = (name: string | null, about: string, site: string | null) =>
      `Dear ${name || "customer"},\n\n${
        kind === "moved" ? `Please note that our ${what} for ${about} has been moved to:` : `This is to confirm our ${what} for ${about} on:`
      }\n\n${when}${site && b.mode !== "remote" ? `\n${site}` : ""}\n\nIf this time doesn't suit you, please reply to this email.\n\nThank you.${signature ? `\n\n${signature}` : ""}`;

    if (b.ticket_id) {
      const { data: t } = await admin.from("as_tickets").select("id, number, subject, contact_id, site_id, gmail_thread_id").eq("id", b.ticket_id).maybeSingle();
      if (!t) return record({ ok: false, error: "Ticket not found" });
      const to = await recipient(admin, t);
      if (!to) return record({ ok: false, error: "This ticket has no customer email address — add a contact with an email." });
      const { data: site } = t.site_id ? await admin.from("as_sites").select("name, address").eq("id", t.site_id).maybeSingle() : { data: null };
      const ref = ticketRef(t.number);
      const id = newMessageId(g.settings.mailbox);
      const raw = await compose({
        from: g.settings.mailbox,
        to,
        subject: replySubject(ref, `${b.mode === "remote" ? "Remote support" : "Visit"} ${kind === "moved" ? "moved to" : "booked for"} ${when}`),
        text: body(greetingName(to.name, to.email), ref, site ? [site.name, site.address].filter(Boolean).join(", ") : null),
        messageId: id,
        ...(await threadHeaders(admin, t.id)),
      });
      const sent = await g.api.send(raw, t.gmail_thread_id);
      await admin.from("as_messages").insert({
        ticket_id: t.id,
        kind: "event",
        author_id: actorId,
        body: `${kind === "moved" ? "New visit time" : "Visit booking"} (${when}) emailed to ${to.email}`,
        email_message_id: id,
        email_status: "sent",
        email_to: to.email,
      });
      if (!t.gmail_thread_id) await admin.from("as_tickets").update({ gmail_thread_id: sent.threadId }).eq("id", t.id);
      return record({ ok: true, to: to.email });
    }

    const { data: p } = await admin.from("as_maint_plans").select("title, customer_id, site_id").eq("id", b.plan_id!).maybeSingle();
    if (!p) return record({ ok: false, error: "Maintenance plan not found" });
    const { data: contact } = await admin.from("as_contacts").select("email, name").eq("customer_id", p.customer_id).not("email", "is", null).order("created_at").limit(1).maybeSingle();
    if (!contact?.email) return record({ ok: false, error: "This customer has no contact with an email address." });
    const { data: site } = p.site_id ? await admin.from("as_sites").select("name, address").eq("id", p.site_id).maybeSingle() : { data: null };
    const raw = await compose({
      from: g.settings.mailbox,
      to: { email: contact.email, name: contact.name || null },
      subject: `${p.title}: ${b.mode === "remote" ? "remote support" : "visit"} ${kind === "moved" ? "moved to" : "booked for"} ${when}`,
      text: body(greetingName(contact.name, contact.email), p.title, site ? [site.name, site.address].filter(Boolean).join(", ") : null),
      messageId: newMessageId(g.settings.mailbox),
    });
    await g.api.send(raw, null);
    return record({ ok: true, to: contact.email });
  } catch (e) {
    return record({ ok: false, error: (e as Error).message });
  }
}
