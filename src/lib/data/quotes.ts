import "server-only";
import { cache } from "react";
import { loadCrmPeople, type Person } from "@/lib/data/crm";
import {
  DEFAULT_THRESHOLDS,
  DEFAULT_VAT,
  type QuoteLine,
  type QuoteMilestone,
  type QuoteOption,
  type QuoteSection,
  type QuoteStatus,
  type Thresholds,
  type VatRate,
  quoteRef,
} from "@/lib/quotes";
import type { QuoteAnswer } from "@/lib/quote-answer";
import type { QuoteContract } from "@/lib/quote-contract";
import { displayStatus, type ClientResponse, type DisplayStatus, type Workflow } from "@/lib/quote-send";
import { createClient } from "@/lib/supabase/server";

type Db = Awaited<ReturnType<typeof createClient>>;

/** Is database update 0080 (quotes) in? Until it is, Quotes says so and nothing else links to it. */
export const quotesReady = cache(async (): Promise<boolean> => {
  const supabase = await createClient();
  const { error } = await supabase.from("quotes").select("id").limit(1);
  return !error;
});

/** Is database update 0081 (approval, sending, the client's link) in? Until it is, the builder says so. */
export const quotesSendReady = cache(async (): Promise<boolean> => {
  const supabase = await createClient();
  const { error } = await supabase.from("quote_approvals").select("id").limit(1);
  return !error;
});

export type QuoteRow = {
  id: string;
  number: number;
  title: string;
  opportunity_id: string;
  tender_id: string | null;
  ticket_id: string | null;
  customer_id: string | null;
  site_id: string | null;
  contact_id: string | null;
  owner_id: string | null;
  status: QuoteStatus;
  current_revision_id: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};
const QUOTE_COLS = "id, number, title, opportunity_id, tender_id, ticket_id, customer_id, site_id, contact_id, owner_id, status, current_revision_id, created_by, created_at, updated_at";

export type QuoteSummary = {
  id: string;
  edit: boolean;
  pricing_view: boolean;
  pricing_edit: boolean;
  cost_view: boolean;
  sell_excl: number | null;
  sell_incl: number | null;
  /** 0081: may change the quote at all (New revision, Withdraw, Reopen). Before 0081: not there — edit is used. */
  manage?: boolean;
};

export type QuoteListItem = QuoteRow & {
  rev: string | null;
  valid_until: string | null;
  customerName: string | null;
  oppNumber: number | null;
  oppTitle: string | null;
  summary: QuoteSummary | null;
  /** Draft / Waiting for approval / Approved / Sent / Expired / Withdrawn (25B). */
  display: DisplayStatus;
  /** 0083: this quote is variation VO-n (null before 0083 or for an ordinary quote). */
  variationNo?: number | null;
};

/** The quotes this person may see (the database decides), newest change first, with value only where they may see prices. */
export async function loadQuotes(supabase: Db, filter: { opportunity?: string; customer?: string; limit?: number } = {}): Promise<QuoteListItem[]> {
  let q = supabase.from("quotes").select(QUOTE_COLS).order("updated_at", { ascending: false }).limit(filter.limit ?? 500);
  if (filter.opportunity) q = q.eq("opportunity_id", filter.opportunity);
  if (filter.customer) q = q.eq("customer_id", filter.customer);
  const { data, error } = await q;
  if (error) return [];
  const rows = (data ?? []) as QuoteRow[];
  if (!rows.length) return [];
  const custIds = [...new Set(rows.map((r) => r.customer_id).filter((x): x is string => !!x))];
  const oppIds = [...new Set(rows.map((r) => r.opportunity_id))];
  const [revs, custs, opps, sums, answers, variations] = await Promise.all([
    supabase.from("quote_revisions").select("id, quote_id, rev, valid_until, status").in("quote_id", rows.map((r) => r.id)).in("status", ["draft", "pending_approval", "approved", "sent"]),
    custIds.length ? supabase.from("as_customers").select("id, name").in("id", custIds) : Promise.resolve({ data: [] }),
    supabase.from("crm_opportunities").select("id, number, title").in("id", oppIds),
    supabase.rpc("quote_summaries", { p_ids: rows.map((r) => r.id) }),
    // 0082: the client's answer. Before 0082 the column isn't there: the query fails and nothing is shown.
    supabase.from("quotes").select("id, client_response").in("id", rows.map((r) => r.id)),
    // 0083: variations (fails quietly before it).
    supabase.from("quotes").select("id, variation_no").in("id", rows.map((r) => r.id)).not("variation_no", "is", null),
  ]);
  const vo = new Map(((variations.error ? [] : variations.data) ?? []).map((v) => [(v as { id: string }).id, (v as { variation_no: number }).variation_no]));
  const answer = new Map(((answers.error ? [] : answers.data) ?? []).map((a) => [(a as { id: string }).id, (a as { client_response: ClientResponse | null }).client_response]));
  type RevRow = { id: string; quote_id: string; rev: string; valid_until: string | null; status: string };
  const revRows = (revs.data ?? []) as RevRow[];
  const rev = new Map(revRows.map((r) => [r.id, r]));
  // The latest sent revision of each quote: its date decides "Expired".
  const sentRev = new Map<string, RevRow>();
  for (const r of revRows) if (r.status === "sent" && (!sentRev.get(r.quote_id) || sentRev.get(r.quote_id)!.rev < r.rev)) sentRev.set(r.quote_id, r);
  const now = Date.now();
  const cust = new Map(((custs.data ?? []) as { id: string; name: string }[]).map((c) => [c.id, c.name]));
  const opp = new Map(((opps.data ?? []) as { id: string; number: number; title: string }[]).map((o) => [o.id, o]));
  const sum = new Map(((sums.data ?? []) as QuoteSummary[]).map((s) => [s.id, s]));
  return rows.map((r) => ({
    ...r,
    rev: r.current_revision_id ? (rev.get(r.current_revision_id)?.rev ?? null) : null,
    valid_until: r.current_revision_id ? (rev.get(r.current_revision_id)?.valid_until ?? null) : null,
    customerName: r.customer_id ? (cust.get(r.customer_id) ?? null) : null,
    oppNumber: opp.get(r.opportunity_id)?.number ?? null,
    oppTitle: opp.get(r.opportunity_id)?.title ?? null,
    summary: sum.get(r.id) ?? null,
    variationNo: vo.get(r.id) ?? null,
    display: displayStatus(
      { status: r.status, revStatus: r.current_revision_id ? rev.get(r.current_revision_id)?.status : null, sentValidUntil: sentRev.get(r.id)?.valid_until ?? null, answer: answer.get(r.id) ?? null },
      now,
    ),
  }));
}

export type Revision = {
  id: string;
  seq: number;
  rev: string;
  status: "draft" | "pending_approval" | "approved" | "sent" | "superseded";
  valid_until: string | null;
  price_display: "lump_sum" | "by_section" | "itemised";
  intro: string | null;
  scope: string | null;
  terms: string | null;
  exclusions: string | null;
  assumptions: string | null;
  payment_terms: string | null;
  deposit_pct: number | null;
  default_vat_code: string;
  note: string | null;
  version: number;
  frozen_at: string | null;
  frozen_by: string | null;
  created_at: string;
  updated_by: string | null;
  updated_at: string;
};
const REV_COLS = "id, seq, rev, status, valid_until, price_display, intro, scope, terms, exclusions, assumptions, payment_terms, deposit_pct, default_vat_code, note, version, frozen_at, frozen_by, created_at, updated_by, updated_at";

export type QuoteEvent = { id: string; revision_id: string | null; kind: string; note: string | null; detail: Record<string, unknown>; created_by: string | null; created_at: string };

const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));

/**
 * One quote and one of its revisions (the current one unless `revId` names another of its revisions),
 * with what this person may see: prices only if the database returns them (pricing.view), costs only
 * with cost.view. null: it doesn't exist or they can't see it.
 */
export async function loadQuote(supabase: Db, id: string, revId?: string | null) {
  const { data: qd } = await supabase.from("quotes").select(QUOTE_COLS).eq("id", id).maybeSingle();
  if (!qd) return null;
  const quote = qd as QuoteRow;
  const { data: revList } = await supabase.from("quote_revisions").select(REV_COLS).eq("quote_id", id).order("seq", { ascending: false });
  const revisions = (revList ?? []) as Revision[];
  const revision = revisions.find((r) => r.id === (revId || quote.current_revision_id)) ?? revisions[0];
  if (!revision) return null;
  const r = revision.id;
  const [options, sections, lines, prices, costs, milestones, events, sums, vat, th, opp, customer, sites, contacts, people, tender] = await Promise.all([
    supabase.from("quote_options").select("id, label, kind, position").eq("revision_id", r).order("position"),
    supabase.from("quote_sections").select("id, option_id, title, description, position").eq("revision_id", r).order("position"),
    supabase.from("quote_lines").select("id, section_id, position, kind, product_id, description, qty, unit, vat_code, show_in_pdf").eq("revision_id", r).order("position").limit(1000),
    supabase.from("quote_line_prices").select("line_id, unit_sell, discount_pct").eq("revision_id", r).limit(1000),
    supabase.from("quote_line_costs").select("line_id, unit_cost, supplier").eq("revision_id", r).limit(1000),
    supabase.from("quote_milestones").select("id, position, label, pct, trigger, due_date").eq("revision_id", r).order("position"),
    supabase.from("quote_events").select("id, revision_id, kind, note, detail, created_by, created_at").eq("quote_id", id).order("created_at", { ascending: false }).limit(200),
    supabase.rpc("quote_summaries", { p_ids: [id] }),
    supabase.from("vat_rates").select("code, label, rate, kind").eq("active", true).order("position"),
    supabase.from("quote_thresholds").select("category_id, max_discount_pct, min_margin_pct, approval_above_value"),
    supabase.from("crm_opportunities").select("id, number, title, stage, category_id, customer_id, site_id, project_id, ticket_id, prospect_name").eq("id", quote.opportunity_id).maybeSingle(),
    quote.customer_id ? supabase.from("as_customers").select("id, name").eq("id", quote.customer_id).maybeSingle() : Promise.resolve({ data: null }),
    quote.customer_id ? supabase.from("as_sites").select("id, name").eq("customer_id", quote.customer_id).order("name") : Promise.resolve({ data: [] }),
    quote.customer_id ? supabase.from("as_contacts").select("id, name, email").eq("customer_id", quote.customer_id).order("name") : Promise.resolve({ data: [] }),
    loadCrmPeople(supabase),
    quote.tender_id ? supabase.from("tenders").select("id, number, reference, title").eq("id", quote.tender_id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const price = new Map(((prices.data ?? []) as { line_id: string; unit_sell: unknown; discount_pct: unknown }[]).map((p) => [p.line_id, p]));
  const cost = new Map(((costs.data ?? []) as { line_id: string; unit_cost: unknown; supplier: string | null }[]).map((c) => [c.line_id, c]));
  const s = ((sums.data ?? []) as QuoteSummary[])[0] ?? { id, edit: false, pricing_view: false, pricing_edit: false, cost_view: false, sell_excl: null, sell_incl: null };
  const o = opp.data as {
    id: string;
    number: number;
    title: string;
    stage: string;
    category_id: string | null;
    customer_id: string | null;
    site_id: string | null;
    project_id: string | null;
    ticket_id: string | null;
    prospect_name: string | null;
  } | null;
  const thRows = (th.data ?? []) as { category_id: string | null; max_discount_pct: unknown; min_margin_pct: unknown; approval_above_value: unknown }[];
  const thRow = thRows.find((t) => o?.category_id && t.category_id === o.category_id) ?? thRows.find((t) => !t.category_id);
  const thresholds: Thresholds = thRow
    ? { max_discount_pct: Number(thRow.max_discount_pct), min_margin_pct: Number(thRow.min_margin_pct), approval_above_value: Number(thRow.approval_above_value) }
    : DEFAULT_THRESHOLDS;
  const outLines: QuoteLine[] = ((lines.data ?? []) as Record<string, unknown>[]).map((l) => {
    const p = price.get(l.id as string);
    const c = cost.get(l.id as string);
    const line: QuoteLine = {
      id: l.id as string,
      section_id: l.section_id as string,
      position: l.position as number,
      kind: l.kind as QuoteLine["kind"],
      product_id: (l.product_id as string | null) ?? null,
      description: (l.description as string) ?? "",
      qty: n(l.qty),
      unit: (l.unit as string | null) ?? null,
      vat_code: (l.vat_code as string | null) ?? null,
      show_in_pdf: l.show_in_pdf !== false,
    };
    // Only what the database returned: no price keys at all without pricing.view.
    if (s.pricing_view) Object.assign(line, { unit_sell: p ? n(p.unit_sell) : null, discount_pct: p ? n(p.discount_pct) : 0 });
    if (s.cost_view) Object.assign(line, { unit_cost: c ? n(c.unit_cost) : null, supplier: c?.supplier ?? null });
    return line;
  });
  const editable = s.edit && quote.status !== "withdrawn" && revision.status === "draft";
  return {
    quote,
    revision,
    revisions: revisions.map((x) => ({ id: x.id, rev: x.rev, status: x.status, frozen_at: x.frozen_at, note: x.note, created_at: x.created_at })),
    options: (options.data ?? []) as QuoteOption[],
    sections: (sections.data ?? []) as QuoteSection[],
    lines: outLines,
    milestones: ((milestones.data ?? []) as QuoteMilestone[]).map((m) => ({ ...m, pct: Number(m.pct) })),
    events: (events.data ?? []) as QuoteEvent[],
    rights: {
      edit: editable,
      /** May change the quote at all (not withdrawn, has edit rights) — for New revision / Reopen. */
      manage: s.manage ?? s.edit,
      pricing_view: s.pricing_view,
      pricing_edit: editable && s.pricing_edit,
      cost_view: s.cost_view,
      cost_edit: editable && s.cost_view,
    },
    vat: ((vat.data ?? []) as { code: string; label: string; rate: unknown; kind: VatRate["kind"] }[]).map((v) => ({ ...v, rate: Number(v.rate) })) as VatRate[],
    thresholds,
    opportunity: o,
    tender: (tender.data as { id: string; number: number; reference: string; title: string } | null) ?? null,
    customerName: (customer.data as { name: string } | null)?.name ?? null,
    sites: (sites.data ?? []) as { id: string; name: string }[],
    contacts: ((contacts.data ?? []) as { id: string; name: string | null; email: string | null }[]).map((k) => ({ id: k.id, name: k.name || k.email || "—" })),
    /** Possible owners (the database accepts only CRM agents and managers). */
    people: people as Person[],
  };
}
export type QuoteData = NonNullable<Awaited<ReturnType<typeof loadQuote>>>;
export { DEFAULT_VAT };

export type QuoteFile = { id: string; name: string; kind: string; size_bytes: number | null; include_in_pack: boolean; created_at: string };
export type QuoteSend = {
  id: string;
  revision_id: string;
  channel: string;
  first: boolean;
  recipient_name: string | null;
  recipient_email: string | null;
  email_status: string;
  email_error: string | null;
  sent_by: string | null;
  sent_at: string;
};

/**
 * The approval / sending side of one revision (database update 0081): what the database says may happen
 * next, the revision's files, and how it was sent. Empty before 0081.
 */
export async function loadQuoteSending(supabase: Db, quoteId: string, revisionId: string, customerId: string | null) {
  if (!(await quotesSendReady())) return null;
  const [wf, files, sends, contacts, company, answers, answer, contract, variation] = await Promise.all([
    supabase.rpc("quote_workflow", { p_revision: revisionId }),
    supabase.from("quote_attachments").select("id, name, kind, size_bytes, include_in_pack, created_at").eq("revision_id", revisionId).order("created_at"),
    supabase.from("quote_sends").select("id, revision_id, channel, first, recipient_name, recipient_email, email_status, email_error, sent_by, sent_at").eq("quote_id", quoteId).order("sent_at", { ascending: false }).limit(50),
    customerId ? supabase.from("as_contacts").select("id, name, email, phone").eq("customer_id", customerId).order("name") : Promise.resolve({ data: [] }),
    supabase.from("quotes").select("last_sent_at, last_reminded_at, sent_revision_id").eq("id", quoteId).maybeSingle(),
    // 0082 (both fail quietly before it: no answers, nothing to show).
    supabase.rpc("quote_responses_for", { p_quote: quoteId }),
    supabase.from("quotes").select("client_response").eq("id", quoteId).maybeSingle(),
    // 0083 (both fail quietly before it: no contract, no variations).
    supabase.rpc("quote_contract_for", { p_quote: quoteId }),
    supabase.from("quotes").select("variation_of, variation_no").eq("id", quoteId).maybeSingle(),
  ]);
  const c = (company.data ?? null) as { last_sent_at: string | null; last_reminded_at: string | null; sent_revision_id: string | null } | null;
  return {
    workflow: (wf.data ?? null) as Workflow | null,
    files: (files.data ?? []) as QuoteFile[],
    sends: (sends.data ?? []) as QuoteSend[],
    /** Who to send to: the client's contacts with an email or phone. */
    recipients: ((contacts.data ?? []) as { id: string; name: string | null; email: string | null; phone: string | null }[]).filter((k) => k.email || k.phone),
    lastSentAt: c?.last_sent_at ?? null,
    lastRemindedAt: c?.last_reminded_at ?? null,
    sentRevisionId: c?.sent_revision_id ?? null,
    /** The client's answers on their link, newest first (0082; null before it). */
    answers: answers.error ? null : ((answers.data ?? []) as QuoteAnswer[]),
    /** The quote's current answer (the sent revision's). */
    answer: answer.error ? null : (((answer.data as { client_response: ClientResponse | null } | null)?.client_response ?? null) as ClientResponse | null),
    /** 0083 is in: Confirm win & convert, milestones and variations can be used. */
    contractsReady: !contract.error,
    /** The contract this quote (or the quote it varies) became, once won; null until then. */
    contract: contract.error ? null : ((contract.data ?? null) as QuoteContract | null),
    /** This quote is variation VO-n of another quote. */
    variation: await variationOf(supabase, variation.error ? null : (variation.data as { variation_of: string | null; variation_no: number | null } | null)),
  };
}
export type QuoteSending = NonNullable<Awaited<ReturnType<typeof loadQuoteSending>>>;

async function variationOf(supabase: Db, v: { variation_of: string | null; variation_no: number | null } | null) {
  if (!v?.variation_of || !v.variation_no) return null;
  const { data } = await supabase.from("quotes").select("number, title").eq("id", v.variation_of).maybeSingle();
  const o = data as { number: number; title: string } | null;
  return { no: v.variation_no, of: v.variation_of, ofRef: o ? quoteRef(o.number) : null, ofTitle: o?.title ?? null };
}

export type CompanySettings = {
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
  default_validity_days: number;
  default_payment_terms: string | null;
  pdf_footer: string | null;
  details_confirmed_at: string | null;
  details_confirmed_by: string | null;
  vat_signed_off_at: string | null;
  vat_signed_off_by: string | null;
  vat_signoff_note: string | null;
  sending_enabled: boolean;
  updated_at: string;
};
const COMPANY_COLS =
  "registered_name, trading_name, company_number, vat_number, address, phone, email, website, bank_name, bank_account_name, bank_iban, bank_bic, logo_path, default_validity_days, default_payment_terms, pdf_footer, details_confirmed_at, details_confirmed_by, vat_signed_off_at, vat_signed_off_by, vat_signoff_note, sending_enabled, updated_at";

/** Admin → Company & PDF (0081). null before 0081 or if this person can't read it. */
export async function loadCompanySettings(supabase: Db): Promise<CompanySettings | null> {
  const { data, error } = await supabase.from("company_settings").select(COMPANY_COLS).eq("id", true).maybeSingle();
  if (error) return null;
  return (data as CompanySettings | null) ?? null;
}

export type TermKind = "intro" | "scope" | "terms" | "exclusions" | "assumptions" | "payment_terms";
export type TermsEntry = { id: string; kind: TermKind; title: string; body: string; position: number; archived_at: string | null; updated_at: string };

/** The terms library (0081): standard wording to insert into a quote. [] before 0081. */
export async function loadTermsLibrary(supabase: Db, opts: { archived?: boolean } = {}): Promise<TermsEntry[]> {
  let q = supabase.from("quote_terms_library").select("id, kind, title, body, position, archived_at, updated_at").order("kind").order("position").order("title");
  if (!opts.archived) q = q.is("archived_at", null);
  const { data, error } = await q;
  if (error) return [];
  return (data ?? []) as TermsEntry[];
}
