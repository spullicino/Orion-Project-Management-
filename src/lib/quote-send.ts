/**
 * Quotes, step 2 (database update 0081): approval, sending, the client's link and reminders — the parts
 * that don't touch the database (shared by the server, the builder, tests and the client's page).
 */

export type RevisionStatus = "draft" | "pending_approval" | "approved" | "sent" | "superseded";
export const REVISION_STATUS_LABEL: Record<RevisionStatus, string> = {
  draft: "Draft",
  pending_approval: "Waiting for approval",
  approved: "Approved — ready to send",
  sent: "Sent",
  superseded: "Replaced",
};

/** Why approval is needed (rule names from the database — never amounts). */
export const APPROVAL_REASON_LABEL: Record<string, string> = {
  discount: "a discount is over the limit",
  margin: "the margin is under the limit",
  margin_unknown: "the margin can't be checked (lines without a cost)",
  value: "the value is over the limit",
  asked: "asked for a check",
};
export const reasonText = (reasons: string[]) => reasons.map((r) => APPROVAL_REASON_LABEL[r] ?? r).join(", ");

export const APPROVAL_STATUS_LABEL: Record<string, string> = {
  pending: "Waiting for approval",
  approved: "Approved",
  rejected: "Rejected",
  changes_requested: "Changes asked for",
  cancelled: "Taken back",
};

export const SEND_CHANNELS = ["email", "whatsapp", "link", "download"] as const;
export type SendChannel = (typeof SEND_CHANNELS)[number];
export const SEND_CHANNEL_LABEL: Record<SendChannel, string> = { email: "Email", whatsapp: "WhatsApp", link: "Copy link", download: "Download PDF" };

export const REMINDER_CHANNELS = ["phone", "email", "whatsapp", "meeting", "other"] as const;
export type ReminderChannel = (typeof REMINDER_CHANNELS)[number];
export const REMINDER_CHANNEL_LABEL: Record<ReminderChannel, string> = { phone: "Phone call", email: "Email", whatsapp: "WhatsApp", meeting: "Meeting", other: "Other" };

/** What the builder gets from quote_workflow (the database decides every part). */
export type Workflow = {
  status: RevisionStatus;
  quote_status: "draft" | "sent" | "withdrawn";
  current: boolean;
  reasons: string[];
  approval: {
    id: string;
    status: string;
    reasons: string[];
    note: string | null;
    requested_by: string | null;
    requested_at: string;
    mine: boolean;
    decided_by: string | null;
    decided_at: string | null;
    decision_note: string | null;
  } | null;
  may: { request: boolean; decide: boolean; back_to_draft: boolean; send: boolean; share: boolean; pdf: boolean; remind: boolean };
  self_approval: boolean;
  blockers: string[];
  sending_enabled: boolean;
  company_confirmed: boolean;
  vat_signed_off: boolean;
  link: { created_at: string; first_viewed_at: string | null; last_viewed_at: string | null; view_count: number } | null;
  sent: { at: string; by: string | null } | null;
};

/** The customer version (app.quote_customer_doc): what the PDF and the client's link show. Never a cost. */
export type CustomerLine = { kind: string; description: string; qty?: number; unit?: string; unit_price?: number; discount_pct?: number; total?: number; vat?: string };
export type CustomerSection = { title: string; description: string | null; subtotal: number | null; lines: CustomerLine[] };
export type CustomerOption = {
  label: string;
  kind: "base" | "alternative" | "optional";
  sell_excl: number;
  vat: { code: string; rate: number; kind: string; base: number; vat: number }[];
  vat_total: number;
  sell_incl: number;
  sections: CustomerSection[];
};
export type CustomerDoc = {
  company: {
    registered_name: string | null;
    trading_name: string | null;
    company_number: string | null;
    vat_number: string | null;
    address: string | null;
    phone: string | null;
    email: string | null;
    website: string | null;
    bank_name: string | null;
    bank_account_name: string | null;
    bank_iban: string | null;
    bank_bic: string | null;
    logo_path: string | null;
    footer: string | null;
    confirmed: boolean;
    vat_signed_off: boolean;
  };
  quote: { ref: string; title: string };
  revision: {
    rev: string;
    valid_until: string | null;
    price_display: "lump_sum" | "by_section" | "itemised";
    intro: string | null;
    scope: string | null;
    terms: string | null;
    exclusions: string | null;
    assumptions: string | null;
    payment_terms: string | null;
    deposit_pct: number | null;
  };
  client: { name: string | null; address: string | null; vat_no: string | null; site: { name: string; address: string | null } | null; contact: { name: string | null; email: string | null } | null } | null;
  options: CustomerOption[];
  milestones: { label: string; pct: number; trigger: string; due_date: string | null }[];
  attachments: { name: string; kind: string; size: number | null }[];
};

/** Placeholder text for company details Shawn hasn't supplied yet — clearly marked, never invented. */
export const placeholder = (what: string) => `[${what} — to be supplied]`;
export const companyLine = (v: string | null | undefined, what: string) => (v && v.trim() ? v.trim() : placeholder(what));

/** The company details a PDF needs before it can be sent (the database checks the same three). */
export function missingCompanyDetails(c: Pick<CustomerDoc["company"], "registered_name" | "vat_number" | "address">): string[] {
  const out: string[] = [];
  if (!c.registered_name?.trim()) out.push("registered name");
  if (!c.vat_number?.trim()) out.push("VAT number");
  if (!c.address?.trim()) out.push("address");
  return out;
}

/** The client's link. The token is a secret: only people who may send ever get it. */
export const quoteLinkUrl = (site: string, token: string) => `${site.replace(/\/$/, "")}/q/${token}`;
export const isQuoteToken = (t: string) => /^[0-9a-f]{48}$/.test(t);

const dmy = (iso: string) => {
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
};

/** The short message for email / WhatsApp. Amounts stay in the PDF, not in the message. */
export function shareMessage(p: { ref: string; rev: string; title: string; contactName?: string | null; validUntil?: string | null; url: string; sender?: string | null }) {
  const hello = p.contactName?.trim() ? `Dear ${p.contactName.trim().split(/\s+/)[0]},` : "Hello,";
  const valid = p.validUntil ? ` It is valid until ${dmy(p.validUntil)}.` : "";
  return `${hello}\n\nPlease find our quotation ${p.ref} rev ${p.rev} — ${p.title}.${valid}\n\nYou can view and download it here:\n${p.url}\n\nKind regards${p.sender ? `,\n${p.sender}` : ""}\nOrion Group`;
}

/** WhatsApp share link (the person picks the chat in WhatsApp; nothing is sent by the app itself). */
export const whatsappLink = (text: string, phone?: string | null) => {
  const digits = (phone ?? "").replace(/[^\d]/g, "").replace(/^00/, "");
  return `https://wa.me/${digits.length >= 8 ? digits : ""}?text=${encodeURIComponent(text)}`;
};

const escHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** The email: the message as written, the link as a button, the PDF attached. No tracking pixel, no images from us. */
export function quoteEmail(p: { ref: string; rev: string; title: string; message: string; url: string }) {
  const subject = `Quotation ${p.ref} rev ${p.rev} — ${p.title}`.slice(0, 200);
  const text = p.message.includes(p.url) ? p.message : `${p.message}\n\n${p.url}`;
  const body = escHtml(p.message.replace(p.url, "").trim()).replace(/\n/g, "<br>");
  const html = `<!doctype html><html><body style="margin:0;padding:24px 12px;background:#f1f5f9;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#0f172a">
<table role="presentation" width="100%" style="max-width:560px;margin:0 auto;background:#fff;border:1px solid #e2e8f0;border-radius:16px"><tr><td style="padding:24px">
<p style="margin:0 0 20px;line-height:1.5">${body}</p>
<a href="${escHtml(p.url)}" style="display:inline-block;background:#2d57a3;color:#fff;padding:12px 22px;border-radius:10px;text-decoration:none;font-weight:600">View quotation ${escHtml(p.ref)} rev ${escHtml(p.rev)}</a>
<p style="margin:20px 0 0;color:#64748b;font-size:13px">The PDF is attached too.</p>
</td></tr></table></body></html>`;
  return { subject, text, html };
}

/** Malta date (yyyy-mm-dd) `days` working days (Mon–Fri) after `fromMs`. The default follow-up: 3. */
export function workingDaysAfter(fromMs: number, days = 3): string {
  const malta = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Malta" }).format(new Date(fromMs));
  const d = new Date(`${malta}T12:00:00Z`);
  let left = days;
  while (left > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    const wd = d.getUTCDay();
    if (wd !== 0 && wd !== 6) left--;
  }
  return d.toISOString().slice(0, 10);
}

export const maltaToday = (nowMs: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Malta" }).format(new Date(nowMs));
const dayDiff = (a: string, b: string) => Math.round((Date.parse(`${a}T12:00:00Z`) - Date.parse(`${b}T12:00:00Z`)) / 86400000);

/** A sent quote to chase: expired, or expiring within 7 days — quiet for 3 days after a reminder. */
export const EXPIRY_WARN_DAYS = 7;
export const REMIND_QUIET_DAYS = 3;
export function expiryState(validUntil: string | null, nowMs: number): "expired" | "soon" | "ok" | null {
  if (!validUntil) return null;
  const left = dayDiff(validUntil, maltaToday(nowMs));
  if (left < 0) return "expired";
  return left <= EXPIRY_WARN_DAYS ? "soon" : "ok";
}
export function needsChasing(q: { status: string; valid_until: string | null; last_reminded_at: string | null }, nowMs: number): boolean {
  if (q.status !== "sent") return false;
  const s = expiryState(q.valid_until, nowMs);
  if (s !== "expired" && s !== "soon") return false;
  return !q.last_reminded_at || nowMs - Date.parse(q.last_reminded_at) > REMIND_QUIET_DAYS * 86400000;
}

/** How a quote shows in lists: its own status, the working revision's step, and expiry once sent. */
export type DisplayStatus = "draft" | "pending_approval" | "approved" | "sent" | "expired" | "withdrawn" | "accepted" | "declined" | "changes_requested";
export const DISPLAY_STATUS_LABEL: Record<DisplayStatus, string> = {
  draft: "Draft",
  pending_approval: "Waiting for approval",
  approved: "Approved",
  sent: "Sent",
  expired: "Expired",
  withdrawn: "Withdrawn",
  accepted: "Accepted",
  declined: "Declined",
  changes_requested: "Changes requested",
};
/** What the client answered on their link (0082), shown on a sent quote. */
export type ClientResponse = "accepted" | "declined" | "changes_requested";
export function displayStatus(
  q: { status: string; revStatus?: string | null; sentValidUntil?: string | null; answer?: ClientResponse | null },
  nowMs: number,
): DisplayStatus {
  if (q.status === "withdrawn") return "withdrawn";
  // Accepted / declined stand whatever is being worked on next; changes requested gives way to the new revision's step.
  if (q.status === "sent" && (q.answer === "accepted" || q.answer === "declined")) return q.answer;
  if (q.revStatus === "pending_approval") return "pending_approval";
  if (q.revStatus === "approved") return "approved";
  if (q.status === "sent" && q.answer === "changes_requested") return "changes_requested";
  if (q.status === "sent") return expiryState(q.sentValidUntil ?? null, nowMs) === "expired" ? "expired" : "sent";
  return "draft";
}

/** The stored PDF of a sent revision: <quote>/sent/<rev>-<first 16 of its SHA-256>.pdf */
export const sentPdfPath = (quoteId: string, rev: string, sha256: string) => `${quoteId}/sent/${rev}-${sha256.slice(0, 16)}.pdf`;
/** An attachment: <quote>/files/<uuid>-<safe name> */
export const attachmentPath = (quoteId: string, id: string, name: string) =>
  `${quoteId}/files/${id}-${name.normalize("NFKD").replace(/[^\w.\- ]+/g, "").replace(/\s+/g, "_").slice(-80) || "file"}`;
export const ATTACHMENT_KINDS = ["drawing", "spec", "datasheet", "other"] as const;
export const ATTACHMENT_KIND_LABEL: Record<(typeof ATTACHMENT_KINDS)[number], string> = { drawing: "Drawing", spec: "Specification", datasheet: "Datasheet", other: "Other" };
export const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;
