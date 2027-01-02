import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { sidebarGroups, type Access } from "@/components/layout/nav-items";
import { HELP_TOPICS } from "@/lib/help";
import { categoryOf } from "@/lib/notify-model";
import { imageSize, quotePdf } from "@/lib/quote-pdf";
import {
  attachmentPath,
  displayStatus,
  expiryState,
  isQuoteToken,
  missingCompanyDetails,
  needsChasing,
  placeholder,
  quoteEmail,
  quoteLinkUrl,
  reasonText,
  sentPdfPath,
  shareMessage,
  whatsappLink,
  workingDaysAfter,
  type CustomerDoc,
} from "@/lib/quote-send";
import { insertTerms } from "@/lib/quote-terms";
import { companySettingsSchema, decideApprovalSchema, sendQuoteSchema, termsSchema } from "@/lib/validation/quotes";
import { WHATS_NEW } from "@/lib/whats-new";

const src = (f: string) => readFileSync(f, "utf8");
const MIG = src("supabase/migrations/20270131000081_quotes_sending.sql");
const RB = src("supabase/rollbacks/20270131000081_quotes_sending.sql");
const fn = (name: string) => {
  const i = MIG.indexOf(`function ${name}(`);
  expect(i, name).toBeGreaterThan(-1);
  return MIG.slice(i, MIG.indexOf("\n$$;", i));
};

// Malta noon on a Friday (2027-01-08 is a Friday).
const FRI = Date.parse("2027-01-08T11:00:00Z");

const DOC: CustomerDoc = {
  company: {
    registered_name: null,
    trading_name: null,
    company_number: null,
    vat_number: null,
    address: null,
    phone: null,
    email: null,
    website: null,
    bank_name: null,
    bank_account_name: null,
    bank_iban: null,
    bank_bic: null,
    logo_path: null,
    footer: null,
    confirmed: false,
    vat_signed_off: false,
  },
  quote: { ref: "QUO-1002", title: "CCTV for the new wing" },
  revision: { rev: "B", valid_until: "2027-02-01", price_display: "itemised", intro: "Thank you.", scope: null, terms: "Standard terms.", exclusions: "Builder's work.", assumptions: null, payment_terms: "30 days", deposit_pct: 30 },
  client: { name: "Harbour Holdings Ltd", address: null, vat_no: null, site: { name: "New wing", address: "Triq il-Port" }, contact: { name: "Maria Camilleri", email: "maria@example.com" } },
  options: [
    {
      label: "Base",
      kind: "base",
      sell_excl: 1000,
      vat: [{ code: "S18", rate: 18, kind: "standard", base: 1000, vat: 180 }],
      vat_total: 180,
      sell_incl: 1180,
      sections: [{ title: "Cameras", description: null, subtotal: 1000, lines: [{ kind: "material", description: "4MP dome camera", qty: 10, unit: "pcs", unit_price: 100, total: 1000, vat: "S18" }] }],
    },
  ],
  milestones: [{ label: "Deposit", pct: 30, trigger: "on_acceptance", due_date: null }],
  attachments: [{ name: "Layout.pdf", kind: "drawing", size: 1000 }],
};
const pdfText = async (draft: boolean, doc = DOC) => Buffer.from(await quotePdf(doc, { draft, issued: "2027-01-08" })).toString("latin1");

describe("Prompt 25B — sending helpers", () => {
  it("approval reasons are rule names in plain English — never amounts", () => {
    expect(reasonText(["discount", "margin_unknown", "value"])).toBe("a discount is over the limit, the margin can't be checked (lines without a cost), the value is over the limit");
    expect(reasonText(["discount"])).not.toMatch(/\d/);
  });
  it("the client's link: a 48-character hex token, no-one else's URL", () => {
    expect(isQuoteToken("a".repeat(48))).toBe(true);
    expect(isQuoteToken("A".repeat(48))).toBe(false);
    expect(isQuoteToken("a".repeat(47))).toBe(false);
    expect(quoteLinkUrl("https://orion-projects.vercel.app/", "ab".repeat(24))).toBe(`https://orion-projects.vercel.app/q/${"ab".repeat(24)}`);
  });
  it("messages: first name, validity, the link; WhatsApp and email never carry amounts", () => {
    const m = shareMessage({ ref: "QUO-1002", rev: "B", title: "CCTV", contactName: "Maria Camilleri", validUntil: "2027-02-01", url: "https://x/q/1" });
    expect(m).toMatch(/^Dear Maria,/);
    expect(m).toContain("valid until 01/02/2027");
    expect(m).toContain("https://x/q/1");
    expect(m).not.toMatch(/€/);
    expect(shareMessage({ ref: "QUO-1", rev: "A", title: "T", url: "u" })).toMatch(/^Hello,/);
    const w = whatsappLink("Hi & bye", "+356 9912 3456");
    expect(w).toBe("https://wa.me/35699123456?text=Hi%20%26%20bye");
    expect(whatsappLink("x", "12")).toBe("https://wa.me/?text=x");
    const e = quoteEmail({ ref: "QUO-1", rev: "A", title: "<b>x</b>", message: "Dear <Jo>,\n\nSee https://x/q/1", url: "https://x/q/1" });
    expect(e.subject).toBe("Quotation QUO-1 rev A — <b>x</b>");
    expect(e.html).toContain("Dear &lt;Jo&gt;,<br><br>See");
    expect(e.html).not.toContain("<Jo>");
    expect(e.html).not.toMatch(/<img/i);
    expect(e.text).toContain("https://x/q/1");
  });
  it("the follow-up date: working days in Malta", () => {
    expect(workingDaysAfter(FRI, 3)).toBe("2027-01-13");
    expect(workingDaysAfter(Date.parse("2027-01-04T10:00:00Z"), 3)).toBe("2027-01-07");
    // 23:30 UTC on Sunday is already Monday in Malta.
    expect(workingDaysAfter(Date.parse("2027-01-10T23:30:00Z"), 1)).toBe("2027-01-12");
  });
  it("expiry and reminders: 7 days' warning, quiet for 3 days after a reminder", () => {
    expect(expiryState("2027-01-07", FRI)).toBe("expired");
    expect(expiryState("2027-01-08", FRI)).toBe("soon");
    expect(expiryState("2027-01-15", FRI)).toBe("soon");
    expect(expiryState("2027-01-16", FRI)).toBe("ok");
    expect(expiryState(null, FRI)).toBeNull();
    const q = { status: "sent", valid_until: "2027-01-10", last_reminded_at: null };
    expect(needsChasing(q, FRI)).toBe(true);
    expect(needsChasing({ ...q, last_reminded_at: "2027-01-07T09:00:00Z" }, FRI)).toBe(false);
    expect(needsChasing({ ...q, last_reminded_at: "2027-01-04T09:00:00Z" }, FRI)).toBe(true);
    expect(needsChasing({ ...q, status: "draft" }, FRI)).toBe(false);
    expect(needsChasing({ ...q, valid_until: "2027-03-01" }, FRI)).toBe(false);
  });
  it("list status: waiting / approved / sent / expired / withdrawn", () => {
    expect(displayStatus({ status: "draft", revStatus: "draft" }, FRI)).toBe("draft");
    expect(displayStatus({ status: "draft", revStatus: "pending_approval" }, FRI)).toBe("pending_approval");
    expect(displayStatus({ status: "sent", revStatus: "approved" }, FRI)).toBe("approved");
    expect(displayStatus({ status: "sent", revStatus: "sent", sentValidUntil: "2027-01-20" }, FRI)).toBe("sent");
    expect(displayStatus({ status: "sent", revStatus: "draft", sentValidUntil: "2027-01-01" }, FRI)).toBe("expired");
    expect(displayStatus({ status: "withdrawn", revStatus: "pending_approval" }, FRI)).toBe("withdrawn");
  });
  it("storage paths the database accepts", () => {
    const q = "11111111-1111-4111-8111-111111111111";
    expect(sentPdfPath(q, "B", "ab".repeat(32))).toBe(`${q}/sent/B-${"ab".repeat(8)}.pdf`);
    expect(attachmentPath(q, "f", "Site plan (rev 2)/../x.pdf")).toBe(`${q}/files/f-Site_plan_rev_2..x.pdf`);
    expect(attachmentPath(q, "f", "éé")).toMatch(/^.+\/files\/f-(ee|file)$/);
  });
  it("company placeholders are marked, never invented", () => {
    expect(placeholder("VAT number")).toBe("[VAT number — to be supplied]");
    expect(missingCompanyDetails({ registered_name: "Orion", vat_number: " ", address: null })).toEqual(["VAT number", "address"]);
  });
  it("library wording is added on a new paragraph, never over what's written, never twice", () => {
    expect(insertTerms(null, " A ")).toBe("A");
    expect(insertTerms("Mine\n", "A")).toBe("Mine\n\nA");
    expect(insertTerms("Mine\n\nA", "A")).toBe("Mine\n\nA");
  });
  it("validation: reasons for reject / changes, an email for email, a real IBAN shape", () => {
    const id = "11111111-1111-4111-8111-111111111111";
    expect(decideApprovalSchema.safeParse({ approval_id: id, decision: "approved" }).success).toBe(true);
    expect(decideApprovalSchema.safeParse({ approval_id: id, decision: "rejected", note: "no" }).success).toBe(false);
    expect(decideApprovalSchema.safeParse({ approval_id: id, decision: "changes_requested", note: "Lower the discount" }).success).toBe(true);
    expect(sendQuoteSchema.safeParse({ revision_id: id, channel: "email", email: "" }).success).toBe(false);
    expect(sendQuoteSchema.safeParse({ revision_id: id, channel: "whatsapp" }).success).toBe(true);
    expect(sendQuoteSchema.safeParse({ revision_id: id, channel: "fax" }).success).toBe(false);
    const base = { default_validity_days: 30 };
    expect(companySettingsSchema.safeParse({ ...base, bank_iban: "MT84 MALT 0110 0001 2345 MTLC AST0 01S" }).success).toBe(true);
    expect(companySettingsSchema.safeParse({ ...base, bank_iban: "not an iban" }).success).toBe(false);
    expect(companySettingsSchema.safeParse({ ...base, default_validity_days: 0 }).success).toBe(false);
    expect(termsSchema.safeParse({ kind: "terms", title: "", body: "x" }).success).toBe(false);
  });
});

describe("Prompt 25B — the customer PDF", () => {
  it("placeholders in red where details are missing; DRAFT on previews only", async () => {
    const draft = await pdfText(true);
    // (The dash is a PDF character code: check the words either side.)
    expect(draft).toMatch(/\[Registered company name .{1,8} to be supplied\]/);
    expect(draft).toMatch(/\[IBAN .{1,8} to be supplied\]/);
    expect(draft).toMatch(/DRAFT .{1,8} NOT SENT/);
    expect(draft).toContain("VAT rates not signed off by the accountant");
    const sent = await pdfText(false, { ...DOC, company: { ...DOC.company, registered_name: "Orion Group Ltd", vat_number: "MT00000000", address: "Malta", confirmed: true, vat_signed_off: true } });
    expect(sent).not.toContain("DRAFT");
    expect(sent).toContain("Orion Group Ltd");
    expect(sent).not.toMatch(/accountant/);
  });
  it("totals excl. / VAT / incl., milestones, terms and the documents list", async () => {
    const t = await pdfText(false);
    for (const x of ["QUO-1002 rev B", "Total excl. VAT", "VAT 18% on", "Total incl. VAT", "Deposit", "Exclusions", "Terms and conditions", "Layout.pdf", "Harbour Holdings Ltd", "page 1 of"]) expect(t, x).toContain(x);
  });
  it("is made only from the customer version, which has no cost at all", async () => {
    const code = (f: string) => src(f).replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "").replace(/margin: \{/g, "");
    expect(code("src/lib/quote-pdf.ts")).not.toMatch(/cost|margin|supplier/);
    const sendTypes = src("src/lib/quote-send.ts");
    const docType = sendTypes.slice(sendTypes.indexOf("export type CustomerLine"), sendTypes.indexOf("/** Placeholder text"));
    expect(docType).not.toMatch(/cost|margin|supplier/);
    const doc = fn("app.quote_customer_doc");
    expect(doc).not.toMatch(/quote_line_costs|unit_cost|supplier/);
    expect(doc).toContain("show_in_pdf");
  });
  it("reads a logo's size (PNG)", () => {
    const png = new Uint8Array(readFileSync("public/brand/orion-logo.png"));
    const s = imageSize(png)!;
    expect(s.format).toBe("PNG");
    expect(s.width).toBeGreaterThan(0);
    expect(imageSize(new Uint8Array([1, 2, 3]))).toBeNull();
  });
});

describe("Prompt 25B — database update 0081", () => {
  it("RLS on every new table; select only; the link's token is never readable", () => {
    const tables = [...MIG.matchAll(/create table public\.(\w+)/g)].map((m) => m[1]);
    expect(tables).toEqual(["company_settings", "quote_terms_library", "quote_approvals", "quote_sent_docs", "quote_links", "quote_sends"]);
    for (const t of tables) expect(MIG).toContain(`alter table public.${t} enable row level security;`);
    expect(MIG).not.toMatch(/grant (insert|update|delete|all)[^;]*public\.(quote_approvals|quote_sent_docs|quote_links|quote_sends)[^;]*to authenticated/);
    const linkGrant = /grant select \(([^)]*)\)\s+on public\.quote_links to authenticated/.exec(MIG);
    expect(linkGrant).not.toBeNull();
    expect(linkGrant![1]).not.toContain("token");
    // What was sent (the customer's prices) needs See pricing.
    expect(MIG).toMatch(/on public\.quote_sent_docs for select to authenticated using \(app\.quote_can\(quote_id, 'pricing\.view'\)\)/);
  });
  it("no self-approval; approvers need Approve quotes and See pricing; the content can't change under the approval", () => {
    const d = fn("public.quote_decide_approval");
    expect(d).toContain("a.requested_by = auth.uid()");
    expect(d).toContain("'quote.approve'");
    expect(d).toContain("'pricing.view'");
    expect(d).toContain("app.quote_doc_hash");
    expect(fn("app.quote_user_may_approve")).toContain("'pricing.view'");
  });
  it("sending is off until the company details are confirmed and the VAT signed off", () => {
    expect(MIG).toContain("constraint company_settings_sending");
    expect(fn("app.quote_send_blockers")).toContain("sending_enabled");
    expect(MIG).toMatch(/new\.details_confirmed_at is null or new\.vat_signed_off_at is null then\s+new\.sending_enabled := false/);
    // Changing a VAT rate clears the sign-off.
    expect(MIG).toContain("vat_rates_signoff");
  });
  it("sent is for good: stored doc, PDF hash and link can't be changed", () => {
    expect(MIG).toContain("What was sent can''t be changed");
    expect(fn("public.quote_send_commit")).toContain("p_hash");
    expect(fn("public.quote_send_commit")).toContain("split_part(p_pdf_path, '/', 2) <> 'sent'");
  });
  it("the client's link: anon may call only the two link functions", () => {
    const anonGrants = [...MIG.matchAll(/grant execute on function public\.(\w+)\([^)]*\) to anon/g)].map((m) => m[1]);
    expect(anonGrants.sort()).toEqual(["quote_link_file", "quote_link_open"]);
    expect(fn("public.quote_link_open")).not.toMatch(/quote_line_costs|unit_cost/);
  });
  it("the rollback refuses anything sent, even forced; restores 0080 exactly", () => {
    expect(RB).toContain("-- select set_config('app.rollback_force', 'on', true);");
    expect(RB).toMatch(/Quotes were sent/);
    expect(RB).toContain("create unique index quote_revisions_one_draft");
    expect(RB).toContain("drop table if exists public.company_settings");
    // quote_summaries gained "manage" (New revision / Withdraw / Reopen whatever the revision's step): drop + create both ways.
    expect(MIG).toContain("drop function public.quote_summaries(uuid[]);");
    expect(RB).toContain("drop function if exists public.quote_summaries(uuid[]);");
  });
});

describe("Prompt 25B — in the app", () => {
  it("the client's page is public, not indexed, not cached, and counts only real clients", () => {
    expect(src("src/lib/supabase/proxy.ts")).toContain('"/q", //');
    expect(src("public/sw.js")).toContain("const SKIP_PATHS = /^\\/(tenders|crm|q)(\\/|$)/;");
    const page = src("src/app/q/[token]/page.tsx");
    expect(page).toContain("robots: { index: false, follow: false, nocache: true }");
    expect(page).toContain('referrer: "no-referrer"');
    expect(page).toContain("!(await isStaffViewer())");
    expect(page.replace(/\/\*[\s\S]*?\*\//g, "")).not.toMatch(/createAdminClient|cost|margin/);
    const link = src("src/lib/quote-link.ts");
    expect(link).toContain('rateLimit("quoteLink"');
    expect(link).toContain("persistSession: false");
    for (const f of ["src/app/q/[token]/pdf/route.ts", "src/app/q/[token]/files/[id]/route.ts"]) {
      const r = src(f);
      expect(r).toContain("no-store");
      expect(r).toContain('rpc("quote_link_file"');
      // The database says yes first; only then the service role signs one minute.
      expect(r.indexOf('rpc("quote_link_file"')).toBeLessThan(r.indexOf("createAdminClient()"));
    }
  });
  it("staff PDF and files: checked and logged by the database before the private bucket is used", () => {
    for (const [f, rpc] of [
      ["src/app/api/quotes/pdf/[rev]/route.ts", "quote_pdf_doc"],
      ["src/app/api/quotes/files/[id]/route.ts", "quote_attachment_download"],
    ]) {
      const r = src(f);
      expect(r).toContain("no-store");
      expect(r.indexOf(`rpc("${rpc}"`)).toBeGreaterThan(-1);
      expect(r.indexOf(`rpc("${rpc}"`)).toBeLessThan(r.indexOf("createAdminClient()"));
    }
    const a = src("src/app/(app)/crm/quotes/send-actions.ts");
    expect(a.indexOf('rpc("quote_send_prepare"')).toBeLessThan(a.indexOf("createAdminClient()"));
    expect(a).toContain('rateLimit("quoteSend"');
  });
  it("company details: administrators only; nothing pre-filled", () => {
    const a = src("src/app/(app)/admin/company/actions.ts");
    expect(a.match(/await requireRole\("admin"\)/g)?.length).toBe(3);
    expect(src("src/components/admin/company-view.tsx")).not.toMatch(/MT\d{8}(?!")|IBAN: MT/);
    expect(src("src/app/(app)/admin/page.tsx")).toContain('href="/admin/company"');
  });
  it("Inbox, My Work and Today know quotes; notifications have a Quotes type", () => {
    const w = src("src/lib/data/work.ts");
    expect(w).toContain('supabase.rpc("quote_approvals_waiting")');
    // The Inbox passes the CRM level (it didn't before 25B, so CRM approvals were missing there).
    expect(src("src/app/(app)/inbox/page.tsx")).toContain("loadInboxActions(supabase, profile, { aftersales, attendance, crm })");
    // Sending doesn't refresh the quote page under the result dialog (the link to copy).
    const sa = src("src/app/(app)/crm/quotes/send-actions.ts");
    const send = sa.slice(sa.indexOf("export async function sendQuote"), sa.indexOf("export async function quoteLink"));
    expect(send).not.toMatch(/refresh\(|revalidatePath\(/);
    // Autosave doesn't refresh the page under the person typing (25A remounted the builder after every save).
    const qa = src("src/app/(app)/crm/quotes/actions.ts");
    expect(qa.slice(qa.indexOf("export async function saveQuote"), qa.indexOf("export async function newRevision"))).not.toContain("revalidatePath(");
    expect(w).toContain('"Approve, ask for changes or reject"');
    expect(w).toContain("needsChasing(");
    expect(src("src/lib/data/crm-hub.ts")).toContain('key: "quotes"');
    expect(categoryOf("quote_approval")).toBe("quotes");
    expect(categoryOf("quote_viewed")).toBe("quotes");
  });
  it("before 0081 the builder and pages say so instead of failing", () => {
    expect(src("src/components/crm/quote-workflow.tsx")).toContain("come with database update 0081");
    expect(src("src/lib/data/quotes.ts")).toContain('supabase.from("quote_approvals").select("id").limit(1)');
    expect(src("src/app/(app)/crm/quotes/terms/page.tsx")).toContain("DatabaseUpdateNotice");
  });
  it("Quote terms in CRM setup for everyone with CRM", () => {
    const a: Access = { role: "manager", crm: true };
    expect(sidebarGroups(a).find((g) => g.key === "crmsetup")?.items.map((i) => i.href)).toContain("/crm/quotes/terms");
  });
  it("help and What's new (and no claim that VAT is verified)", () => {
    expect(WHATS_NEW.find((e) => e.id === "2027-01-09-quotes-sending")).toMatchObject({ help: "/help#quotes", minRole: "manager" });
    const h = HELP_TOPICS.find((t) => t.id === "quotes")!;
    expect(h.guides.map((g) => g.title)).toEqual(expect.arrayContaining(["Approval", "The PDF", "Send it to the client", "Reminders, expiry and withdrawing", "Files"]));
    const all = JSON.stringify(h) + WHATS_NEW[0].body;
    expect(all).toContain("does not check VAT law");
    expect(all).not.toMatch(/VAT (is )?(legally )?(verified|compliant)/i);
  });
});
