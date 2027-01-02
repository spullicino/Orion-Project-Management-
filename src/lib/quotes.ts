/**
 * Quotes (database update 0080): the pure parts — types, labels, references, the totals (the same sums as
 * the database's quote_totals, so the builder shows the new total while you type), pasting rows from
 * Excel, and the approval warnings. Nothing here reads the database.
 */

export const quoteRef = (n: number) => `QUO-${n}`;

/** Does a quote match what was typed? QUO-1001, 1001, the title, the client or the opportunity (OPP-12). */
export function quoteMatches(q: { number: number; title: string; customerName: string | null; oppNumber: number | null; oppTitle: string | null }, typed: string): boolean {
  const t = typed.trim().toLowerCase();
  if (!t) return true;
  const digits = t.replace(/^quo[\s#-]*/, "");
  if (/^\d+$/.test(digits) && String(q.number).startsWith(digits)) return true;
  return [q.title, q.customerName, q.oppTitle, q.oppNumber ? `opp-${q.oppNumber}` : null].some((x) => x?.toLowerCase().includes(t));
}

/** A, B … Z, AA, AB … (the same as the database's app.quote_rev_letter). */
export function revLetter(seq: number): string {
  if (seq <= 26) return String.fromCharCode(64 + seq);
  return String.fromCharCode(64 + Math.floor((seq - 1) / 26)) + String.fromCharCode(65 + ((seq - 1) % 26));
}

export type QuoteStatus = "draft" | "sent" | "withdrawn";
export const QUOTE_STATUS_LABEL: Record<QuoteStatus, string> = { draft: "Draft", sent: "Sent", withdrawn: "Withdrawn" };

export const LINE_KINDS = ["material", "labour", "subcontract", "equipment", "provisional_sum", "note"] as const;
export type LineKind = (typeof LINE_KINDS)[number];
export const LINE_KIND_LABEL: Record<LineKind, string> = {
  material: "Material",
  labour: "Labour",
  subcontract: "Subcontract",
  equipment: "Equipment",
  provisional_sum: "Provisional sum",
  note: "Note (no price)",
};

export const OPTION_KINDS = ["base", "alternative", "optional"] as const;
export type OptionKind = (typeof OPTION_KINDS)[number];
export const OPTION_KIND_LABEL: Record<OptionKind, string> = { base: "Base", alternative: "Alternative", optional: "Optional add-on" };

export const PRICE_DISPLAYS = ["by_section", "lump_sum", "itemised"] as const;
export type PriceDisplay = (typeof PRICE_DISPLAYS)[number];
export const PRICE_DISPLAY_LABEL: Record<PriceDisplay, string> = {
  by_section: "A total per section",
  lump_sum: "One total only",
  itemised: "Every line priced",
};

export const MILESTONE_TRIGGERS = ["on_acceptance", "on_start", "on_completion", "on_date", "manual"] as const;
export type MilestoneTrigger = (typeof MILESTONE_TRIGGERS)[number];
export const MILESTONE_TRIGGER_LABEL: Record<MilestoneTrigger, string> = {
  on_acceptance: "On acceptance",
  on_start: "On starting work",
  on_completion: "On completion",
  on_date: "On a date",
  manual: "When agreed",
};

export type VatRate = { code: string; label: string; rate: number; kind: "standard" | "reduced" | "zero" | "exempt" | "reverse_charge" };
/** The rates 0080 adds (the database's vat_rates is the source; this is for the first paint and tests). */
export const DEFAULT_VAT: VatRate[] = [
  { code: "S18", label: "Standard 18%", rate: 18, kind: "standard" },
  { code: "R7", label: "Reduced 7%", rate: 7, kind: "reduced" },
  { code: "R5", label: "Reduced 5%", rate: 5, kind: "reduced" },
  { code: "Z0", label: "Zero-rated 0%", rate: 0, kind: "zero" },
  { code: "EX", label: "Exempt", rate: 0, kind: "exempt" },
  { code: "RC", label: "Reverse charge", rate: 0, kind: "reverse_charge" },
];

export type Thresholds = { max_discount_pct: number; min_margin_pct: number; approval_above_value: number };
export const DEFAULT_THRESHOLDS: Thresholds = { max_discount_pct: 10, min_margin_pct: 20, approval_above_value: 50000 };

export type QuoteOption = { id: string; label: string; kind: OptionKind; position: number };
export type QuoteSection = { id: string; option_id: string; title: string; description: string | null; position: number };
export type QuoteLine = {
  id: string;
  section_id: string;
  position: number;
  kind: LineKind;
  product_id: string | null;
  description: string;
  qty: number | null;
  unit: string | null;
  vat_code: string | null;
  show_in_pdf: boolean;
  /** Only when this person may see prices (pricing.view); otherwise left out. */
  unit_sell?: number | null;
  discount_pct?: number | null;
  /** Only with cost.view. */
  unit_cost?: number | null;
  supplier?: string | null;
};
export type QuoteMilestone = { id: string; position: number; label: string; pct: number; trigger: MilestoneTrigger; due_date: string | null };

// ------------------------------------------------------------------ Money
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
};

/** One line's price excl. VAT: qty × unit price × (1 − discount), to the cent. Notes and unpriced lines: null. */
export function lineSell(l: Pick<QuoteLine, "kind" | "qty" | "unit_sell" | "discount_pct">): number | null {
  const q = num(l.qty);
  const p = num(l.unit_sell);
  if (l.kind === "note" || q === null || p === null) return null;
  return round2(q * p * (1 - (num(l.discount_pct) ?? 0) / 100));
}
export function lineCost(l: Pick<QuoteLine, "kind" | "qty" | "unit_cost">): number | null {
  const q = num(l.qty);
  const c = num(l.unit_cost);
  if (l.kind === "note" || q === null || c === null) return null;
  return round2(q * c);
}

export type VatPart = { code: string; rate: number; kind: VatRate["kind"]; base: number; vat: number };
export type OptionTotals = {
  option_id: string;
  lines: number;
  priced: number;
  costed: number;
  sell_excl: number;
  vat: VatPart[];
  vat_total: number;
  sell_incl: number;
  cost: number | null;
  margin: number | null;
  margin_pct: number | null;
  max_discount: number;
};

/**
 * The totals of one option — the same sums as the database's quote_totals: VAT per rate on the total at
 * that rate, rounded to the cent; zero-rated, exempt and reverse-charge lines carry no VAT.
 */
export function optionTotals(optionId: string, sections: QuoteSection[], lines: QuoteLine[], defaultVat: string, rates: VatRate[] = DEFAULT_VAT): OptionTotals {
  const secIds = new Set(sections.filter((s) => s.option_id === optionId).map((s) => s.id));
  const mine = lines.filter((l) => secIds.has(l.section_id));
  const byRate = new Map<string, number>();
  let sell = 0;
  let cost = 0;
  let priced = 0;
  let costed = 0;
  let maxDiscount = 0;
  for (const l of mine) {
    maxDiscount = Math.max(maxDiscount, num(l.discount_pct) ?? 0);
    const s = lineSell(l);
    if (s !== null) {
      priced++;
      sell = round2(sell + s);
      const code = l.vat_code || defaultVat;
      byRate.set(code, round2((byRate.get(code) ?? 0) + s));
    }
    const c = lineCost(l);
    if (c !== null) {
      costed++;
      cost = round2(cost + c);
    }
  }
  const vat: VatPart[] = [...byRate.entries()]
    .map(([code, base]) => {
      const r = rates.find((x) => x.code === code) ?? { code, rate: 0, kind: "zero" as const, label: code };
      const taxed = r.kind === "standard" || r.kind === "reduced";
      return { code, rate: r.rate, kind: r.kind, base, vat: taxed ? round2((base * r.rate) / 100) : 0 };
    })
    .sort((a, b) => b.rate - a.rate || a.code.localeCompare(b.code));
  const vatTotal = round2(vat.reduce((t, v) => t + v.vat, 0));
  const hasCost = costed > 0;
  return {
    option_id: optionId,
    lines: mine.filter((l) => l.kind !== "note").length,
    priced,
    costed,
    sell_excl: sell,
    vat,
    vat_total: vatTotal,
    sell_incl: round2(sell + vatTotal),
    cost: hasCost ? cost : null,
    margin: hasCost ? round2(sell - cost) : null,
    margin_pct: hasCost && sell > 0 ? Math.round(((sell - cost) / sell) * 1000) / 10 : null,
    max_discount: maxDiscount,
  };
}

/** Section subtotal excl. VAT (for "A total per section"). */
export function sectionSell(sectionId: string, lines: QuoteLine[]): number {
  return round2(lines.filter((l) => l.section_id === sectionId).reduce((t, l) => t + (lineSell(l) ?? 0), 0));
}

/** "€12,300.00" — quotes show cents. */
export function money(n: number | string | null | undefined): string {
  const v = num(n);
  if (v === null) return "—";
  return `${v < 0 ? "−" : ""}€${Math.abs(v).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

// ------------------------------------------------------------------ Approval warnings (shown, not yet enforced: 25B)
export type Warning = { key: "discount" | "margin" | "value" | "unpriced" | "uncosted"; text: string };
export function quoteWarnings(t: OptionTotals, th: Thresholds, see: { price: boolean; cost: boolean }): Warning[] {
  const out: Warning[] = [];
  if (!see.price) return out;
  if (t.lines > 0 && t.priced < t.lines) out.push({ key: "unpriced", text: `${t.lines - t.priced} line${t.lines - t.priced === 1 ? "" : "s"} without a price` });
  if (t.max_discount > th.max_discount_pct) out.push({ key: "discount", text: `A discount over ${th.max_discount_pct}% needs approval` });
  if (t.sell_excl > th.approval_above_value) out.push({ key: "value", text: `Over ${money(th.approval_above_value)} excl. VAT needs approval` });
  if (see.cost) {
    if (t.margin_pct !== null && t.margin_pct < th.min_margin_pct) out.push({ key: "margin", text: `Margin under ${th.min_margin_pct}% needs approval` });
    if (t.lines > 0 && t.costed < t.priced) out.push({ key: "uncosted", text: `${t.priced - t.costed} priced line${t.priced - t.costed === 1 ? "" : "s"} without a cost` });
  }
  return out;
}

// ------------------------------------------------------------------ Paste from Excel
/** A number typed the European or English way: "1.234,50", "1,234.50", "€ 250", "12%". */
export function parseNumber(raw: string): number | null {
  let s = raw.replace(/[€\s%]/g, "").replace(/\u00a0/g, "");
  if (!s) return null;
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(s) || /^-?\d+,\d+$/.test(s)) s = s.replace(/\./g, "").replace(",", ".");
  else s = s.replace(/,/g, "");
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

export type PastedRow = { description: string; qty: number | null; unit: string | null; unit_sell: number | null; unit_cost: number | null };
/**
 * Rows copied from Excel (tab-separated): Description, Qty, Unit, Unit price, Unit cost — the columns the
 * builder shows, in that order; missing columns stay empty. A first row of headings is skipped.
 */
export function parsePastedRows(text: string): PastedRow[] {
  const rows = text.replace(/\r/g, "").split("\n").filter((r) => r.trim() !== "");
  const out: PastedRow[] = [];
  rows.forEach((r, i) => {
    const c = r.split("\t").map((x) => x.trim());
    if (i === 0 && /^(desc|item|description)/i.test(c[0] ?? "") && (c[1] === undefined || parseNumber(c[1]) === null)) return;
    if (!c[0] && c.slice(1).every((x) => !x)) return;
    out.push({
      description: (c[0] ?? "").slice(0, 2000),
      qty: c[1] !== undefined ? parseNumber(c[1]) : null,
      unit: c[2] ? c[2].slice(0, 20) : null,
      unit_sell: c[3] !== undefined ? parseNumber(c[3]) : null,
      unit_cost: c[4] !== undefined ? parseNumber(c[4]) : null,
    });
  });
  return out.slice(0, 500);
}

// ------------------------------------------------------------------ The save document
/** What the builder sends to quote_save: money keys only where this person may change them. */
export function saveDoc(
  part: {
    options?: QuoteOption[];
    sections?: QuoteSection[];
    lines?: QuoteLine[];
    milestones?: QuoteMilestone[];
    revision?: Record<string, unknown>;
    quote?: Record<string, unknown>;
  },
  may: { price: boolean; cost: boolean },
) {
  const doc: Record<string, unknown> = {};
  if (part.quote) doc.quote = part.quote;
  if (part.revision) doc.revision = part.revision;
  if (part.options) doc.options = part.options.map((o, i) => ({ id: o.id, label: o.label, kind: o.kind, position: i }));
  if (part.sections) doc.sections = part.sections.map((s, i) => ({ id: s.id, option_id: s.option_id, title: s.title || "Section", description: s.description, position: i }));
  if (part.lines)
    doc.lines = part.lines.map((l, i) => {
      const row: Record<string, unknown> = {
        id: l.id,
        section_id: l.section_id,
        position: i,
        kind: l.kind,
        product_id: l.product_id,
        description: l.description,
        qty: l.qty,
        unit: l.unit,
        vat_code: l.vat_code,
        show_in_pdf: l.show_in_pdf,
      };
      if (may.price) Object.assign(row, { unit_sell: l.unit_sell ?? null, discount_pct: l.discount_pct ?? 0 });
      if (may.cost) Object.assign(row, { unit_cost: l.unit_cost ?? null, supplier: l.supplier ?? null });
      return row;
    });
  if (part.milestones) doc.milestones = part.milestones.map((m, i) => ({ ...m, position: i }));
  return doc;
}

/** A new empty line at the end of a section. */
export function blankLine(sectionId: string, id: string, kind: LineKind = "material"): QuoteLine {
  return { id, section_id: sectionId, position: 0, kind, product_id: null, description: "", qty: kind === "note" ? null : 1, unit: kind === "labour" ? "h" : "pcs", vat_code: null, show_in_pdf: true };
}

/** Move an item up (-1) or down (+1) among those matching `same`, keeping the rest in place. */
export function moveWithin<T extends { id: string }>(items: T[], id: string, dir: -1 | 1, same: (x: T) => boolean = () => true): T[] {
  const idx = items.findIndex((x) => x.id === id);
  if (idx < 0) return items;
  let j = idx + dir;
  while (j >= 0 && j < items.length && !same(items[j])) j += dir;
  if (j < 0 || j >= items.length) return items;
  const out = items.slice();
  [out[idx], out[j]] = [out[j], out[idx]];
  return out;
}
