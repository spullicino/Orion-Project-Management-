import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createActions, CRM_ITEMS, type Access } from "@/components/layout/nav-items";
import { isCrmPermission, MODULE_SCOPES, PERMISSION_KEYS } from "@/lib/access/model";
import { HELP_TOPICS } from "@/lib/help";
import {
  DEFAULT_THRESHOLDS,
  blankLine,
  lineCost,
  lineSell,
  money,
  moveWithin,
  optionTotals,
  parseNumber,
  parsePastedRows,
  quoteMatches,
  quoteRef,
  quoteWarnings,
  revLetter,
  saveDoc,
  sectionSell,
  type QuoteLine,
  type QuoteSection,
} from "@/lib/quotes";
import { exactRef, SEARCH_GROUPS } from "@/lib/search";
import { createQuoteSchema, saveQuoteSchema } from "@/lib/validation/quotes";
import { WHATS_NEW } from "@/lib/whats-new";

const src = (f: string) => readFileSync(f, "utf8");
const MIG = src("supabase/migrations/20270130000080_quotes_base.sql");
const RB = src("supabase/rollbacks/20270130000080_quotes_base.sql");

const S: QuoteSection[] = [
  { id: "s1", option_id: "o1", title: "Works", description: null, position: 0 },
  { id: "s2", option_id: "o2", title: "Alt", description: null, position: 0 },
];
const L = (p: Partial<QuoteLine>): QuoteLine => ({ ...blankLine("s1", Math.random().toString(36)), ...p });

describe("Prompt 25A — quote maths (the same sums as the database's quote_totals)", () => {
  it("lines: qty × price × (1 − discount), to the cent; notes and unpriced lines count nothing", () => {
    expect(lineSell({ kind: "material", qty: 40, unit_sell: 250, discount_pct: 5 })).toBe(9500);
    expect(lineSell({ kind: "labour", qty: 3, unit_sell: 33.333, discount_pct: 0 })).toBe(100);
    expect(lineSell({ kind: "material", qty: 1.5, unit_sell: 0.1, discount_pct: 0 })).toBe(0.15);
    expect(lineSell({ kind: "note", qty: 1, unit_sell: 100, discount_pct: 0 })).toBeNull();
    expect(lineSell({ kind: "material", qty: 2, unit_sell: null, discount_pct: 0 })).toBeNull();
    expect(lineCost({ kind: "material", qty: 40, unit_cost: 180 })).toBe(7200);
  });

  it("the worked example from the RLS test: €12,300 excl., VAT €1,710 + €196, €14,206 incl., margin 27.2%", () => {
    const lines = [
      L({ kind: "material", qty: 40, unit_sell: 250, discount_pct: 5, unit_cost: 180 }),
      L({ kind: "labour", qty: 80, unit_sell: 35, discount_pct: 0, vat_code: "R7", unit_cost: 22 }),
      L({ kind: "note", description: "Cabling by others" }),
      L({ section_id: "s2", qty: 1, unit_sell: 999 }),
    ];
    const t = optionTotals("o1", S, lines, "S18");
    expect(t).toMatchObject({ lines: 2, priced: 2, costed: 2, sell_excl: 12300, vat_total: 1906, sell_incl: 14206, cost: 8960, margin: 3340, margin_pct: 27.2, max_discount: 5 });
    expect(t.vat).toEqual([
      { code: "S18", rate: 18, kind: "standard", base: 9500, vat: 1710 },
      { code: "R7", rate: 7, kind: "reduced", base: 2800, vat: 196 },
    ]);
    expect(optionTotals("o2", S, lines, "S18").sell_excl).toBe(999);
    expect(sectionSell("s1", lines)).toBe(12300);
  });

  it("zero-rated, exempt and reverse charge carry no VAT; VAT per rate is rounded once on its total", () => {
    const lines = [L({ qty: 1, unit_sell: 100, vat_code: "Z0" }), L({ qty: 1, unit_sell: 100, vat_code: "EX" }), L({ qty: 1, unit_sell: 100, vat_code: "RC" })];
    expect(optionTotals("o1", S, lines, "S18")).toMatchObject({ sell_excl: 300, vat_total: 0, sell_incl: 300 });
    // 3 × €0.05 at 18%: per line 0.01 × 3 = 0.03, on the total 0.15 × 18% = 0.027 → 0.03 — rounded on the total.
    const small = [L({ qty: 1, unit_sell: 0.05 }), L({ qty: 1, unit_sell: 0.05 }), L({ qty: 1, unit_sell: 0.05 })];
    expect(optionTotals("o1", S, small, "S18").vat_total).toBe(0.03);
    // No cost at all: no cost or margin (never a fake 100% margin).
    expect(optionTotals("o1", S, [L({ qty: 1, unit_sell: 100 })], "S18")).toMatchObject({ cost: null, margin: null, margin_pct: null });
  });

  it("warnings: discount over 10%, margin under 20%, value over €50,000 — margin only with cost access", () => {
    const t = optionTotals("o1", S, [L({ qty: 1, unit_sell: 60000, discount_pct: 12, unit_cost: 50000 })], "S18");
    const all = quoteWarnings(t, DEFAULT_THRESHOLDS, { price: true, cost: true }).map((w) => w.key);
    expect(all).toEqual(["discount", "value", "margin"]);
    expect(quoteWarnings(t, DEFAULT_THRESHOLDS, { price: true, cost: false }).map((w) => w.key)).toEqual(["discount", "value"]);
    expect(quoteWarnings(t, DEFAULT_THRESHOLDS, { price: false, cost: true })).toEqual([]);
  });

  it("references, revisions, money and search", () => {
    expect(quoteRef(1001)).toBe("QUO-1001");
    expect([1, 2, 26, 27, 28, 52, 53].map(revLetter)).toEqual(["A", "B", "Z", "AA", "AB", "AZ", "BA"]);
    expect(MIG).toContain("chr(64 + ((p_seq - 1) / 26)) || chr(65 + ((p_seq - 1) % 26))");
    expect(money(12300)).toBe("€12,300.00");
    expect(money(null)).toBe("—");
    expect(exactRef("quo1001")).toBe("QUO-1001");
    expect(exactRef("QUO-1001")).toBe("QUO-1001");
    const q = { number: 1001, title: "CCTV upgrade", customerName: "Acme Hotels", oppNumber: 12, oppTitle: "CCTV" };
    expect(["QUO-1001", "quo 10", "1001", "acme", "cctv", "opp-12"].every((t) => quoteMatches(q, t))).toBe(true);
    expect(quoteMatches(q, "QUO-2")).toBe(false);
    expect(SEARCH_GROUPS.find((g) => g.key === "quotes")?.kinds).toEqual(["quote"]);
  });
});

describe("Prompt 25A — pasting from Excel", () => {
  it("numbers the European or English way", () => {
    expect(["1.234,50", "1,234.50", "€ 250", "12%", "0,5", "", "abc"].map(parseNumber)).toEqual([1234.5, 1234.5, 250, 12, 0.5, null, null]);
  });
  it("tab-separated rows: Description, Qty, Unit, Price, Cost — headings skipped, blank rows dropped", () => {
    const rows = parsePastedRows("Description\tQty\tUnit\tPrice\tCost\r\nCamera 4MP\t40\tpcs\t250\t180\n\nInstall\t80\th\t35\nCable");
    expect(rows).toEqual([
      { description: "Camera 4MP", qty: 40, unit: "pcs", unit_sell: 250, unit_cost: 180 },
      { description: "Install", qty: 80, unit: "h", unit_sell: 35, unit_cost: null },
      { description: "Cable", qty: null, unit: null, unit_sell: null, unit_cost: null },
    ]);
  });
});

describe("Prompt 25A — the builder sends only the money it may change", () => {
  const line = L({ id: "11111111-1111-4111-8111-000000000001", section_id: "22222222-2222-4222-8222-000000000001", qty: 2, unit_sell: 10, unit_cost: 5, supplier: "X" });
  it("no pricing / cost rights: no price or cost keys at all (the database refuses them otherwise)", () => {
    const d = saveDoc({ lines: [line] }, { price: false, cost: false }) as { lines: Record<string, unknown>[] };
    expect(Object.keys(d.lines[0])).not.toEqual(expect.arrayContaining(["unit_sell"]));
    for (const k of ["unit_sell", "discount_pct", "unit_cost", "supplier"]) expect(d.lines[0]).not.toHaveProperty(k);
    const p = saveDoc({ lines: [line] }, { price: true, cost: false }) as { lines: Record<string, unknown>[] };
    expect(p.lines[0]).toMatchObject({ unit_sell: 10, discount_pct: 0 });
    expect(p.lines[0]).not.toHaveProperty("unit_cost");
    const c = saveDoc({ lines: [line] }, { price: false, cost: true }) as { lines: Record<string, unknown>[] };
    expect(c.lines[0]).toMatchObject({ unit_cost: 5, supplier: "X" });
    expect(c.lines[0]).not.toHaveProperty("unit_sell");
  });
  it("the save passes validation; one Base option; milestones at most 100%", () => {
    const rev = "33333333-3333-4333-8333-000000000001";
    const opt = { id: "44444444-4444-4444-8444-000000000001", label: "Base", kind: "base" as const, position: 0 };
    const doc = saveDoc({ options: [opt], lines: [line] }, { price: true, cost: true });
    expect(saveQuoteSchema.safeParse({ revision_id: rev, version: 1, doc }).success).toBe(true);
    expect(saveQuoteSchema.safeParse({ revision_id: rev, version: 1, doc: { options: [{ ...opt, kind: "alternative" }] } }).success).toBe(false);
    const m = (pct: number) => ({ id: crypto.randomUUID(), position: 0, label: "Stage", pct, trigger: "manual", due_date: null });
    expect(saveQuoteSchema.safeParse({ revision_id: rev, version: 1, doc: { milestones: [m(60), m(40)] } }).success).toBe(true);
    expect(saveQuoteSchema.safeParse({ revision_id: rev, version: 1, doc: { milestones: [m(60), m(50)] } }).success).toBe(false);
    expect(saveQuoteSchema.safeParse({ revision_id: rev, version: 1, doc: { extra: 1 } }).success).toBe(false);
    expect(createQuoteSchema.safeParse({ opportunity_id: "nope" }).success).toBe(false);
  });
  it("moving a line stays inside its section", () => {
    const a = [{ id: "a", s: 1 }, { id: "b", s: 2 }, { id: "c", s: 1 }];
    expect(moveWithin(a, "a", 1, (x) => x.s === 1).map((x) => x.id)).toEqual(["c", "b", "a"]);
    expect(moveWithin(a, "a", -1).map((x) => x.id)).toEqual(["a", "b", "c"]);
  });
  it("the builder and loader never ask for prices or costs the database won't give, and say what's hidden", () => {
    const loader = src("src/lib/data/quotes.ts");
    expect(loader).toContain("if (s.pricing_view) Object.assign(line");
    expect(loader).toContain("if (s.cost_view) Object.assign(line");
    const b = src("src/components/crm/quote-builder.tsx");
    expect(b).toContain("Prices are hidden");
    expect(b).toContain(`{see.cost && <th className="w-24 px-2 py-1 text-right font-medium">Unit cost</th>}`);
    expect(b).toContain("Someone else changed this quote");
    for (const f of ["src/app/(app)/crm/quotes/page.tsx", "src/app/(app)/crm/quotes/[id]/page.tsx"]) expect(src(f)).toContain("SKIP_OFFLINE_META");
  });
});

describe("Prompt 25A — database update 0080", () => {
  it("permissions: quote.* and cost.view, CRM only; All quotes", () => {
    for (const p of ["quote.edit", "quote.approve", "quote.send", "quote.export", "cost.view"]) {
      expect(PERMISSION_KEYS).toContain(p);
      expect(isCrmPermission(p)).toBe(true);
    }
    expect(isCrmPermission("pricing.view")).toBe(false);
    expect(MODULE_SCOPES.map((m) => m.id)).toContain("quotes");
    expect(MIG).toContain("cardinality(permissions) between 1 and 22");
    expect(MIG).toContain("p_id not in ('tenders', 'opportunities', 'quotes')");
  });
  it("RLS on every new table; select only — changes through checked functions; money in its own tables", () => {
    const tables = [...MIG.matchAll(/create table public\.(\w+)/g)].map((m) => m[1]);
    expect(tables).toEqual(["vat_rates", "quote_thresholds", "quotes", "quote_revisions", "quote_options", "quote_sections", "quote_lines", "quote_line_prices", "quote_line_costs", "quote_milestones", "quote_attachments", "quote_events"]);
    for (const t of tables) expect(MIG).toContain(`alter table public.${t} enable row level security;`);
    expect(MIG).toContain(`on public.quote_line_prices for select to authenticated using (app.quote_can(quote_id, 'pricing.view'))`);
    expect(MIG).toContain(`on public.quote_line_costs for select to authenticated using (app.quote_can(quote_id, 'cost.view'))`);
    expect(MIG).not.toMatch(/grant (insert|update|delete|all)[^;]*public\.quotes[^;]*to authenticated/);
    // quote_lines (seen by everyone who sees the quote) hold no money.
    const lines = /create table public\.quote_lines \(([\s\S]*?)\n\);/.exec(MIG)![1];
    expect(lines).not.toMatch(/sell|cost|price|discount/);
    // Milestones are percentages, not amounts.
    expect(/create table public\.quote_milestones \(([\s\S]*?)\n\);/.exec(MIG)![1]).not.toMatch(/amount/);
    // Search: security invoker, no price columns.
    const search = MIG.slice(MIG.indexOf("function public.search_quotes"));
    expect(search.slice(0, 400)).toContain("security invoker");
    expect(search.slice(0, search.indexOf("$$;", search.indexOf("begin")))).not.toMatch(/quote_line_prices|unit_sell|sell_excl/);
  });
  it("locked revisions never change (triggers); the rollback refuses quotes and never drops locked ones", () => {
    expect(MIG).toContain("create trigger quote_revisions_before before insert or update or delete on public.quote_revisions");
    for (const t of ["quote_options", "quote_sections", "quote_lines", "quote_line_prices", "quote_line_costs", "quote_milestones", "quote_attachments"]) expect(MIG).toContain(`create trigger ${t}_before before insert or update or delete on public.${t}`);
    expect(RB).toContain("-- select set_config('app.rollback_force', 'on', true);");
    expect(RB).toMatch(/frozen_at is not null\) then\s+raise exception 'Quotes with locked revisions exist/);
    expect(RB).toContain("cardinality(permissions) between 1 and 17");
    expect(RB).toContain("p_id not in ('tenders', 'opportunities')");
  });
});

describe("Prompt 25A — in the app", () => {
  it("Quotes is live in the CRM menu; + Create → Quote (for this client on its page)", () => {
    const q = CRM_ITEMS.find((i) => i.href === "/crm/quotes")!;
    expect(q.later).toBeFalsy();
    const a: Access = { role: "manager", crm: true };
    expect(createActions(a, { pathname: "/home", desktop: true }).find((x) => x.key === "quote")?.href).toBe("/crm/quotes/new");
    expect(createActions(a, { pathname: "/clients/11111111-1111-4111-8111-111111111111" }).find((x) => x.key === "quote")?.href).toBe("/crm/quotes/new?client=11111111-1111-4111-8111-111111111111");
    expect(createActions({ role: "manager", crm: false }, { pathname: "/home", desktop: true }).some((x) => x.key === "quote")).toBe(false);
  });
  it("before 0080: Quotes says so, and the links and cards are hidden", () => {
    expect(src("src/app/(app)/crm/quotes/page.tsx")).toContain("Comes with database update 0080");
    expect(src("src/app/(app)/crm/opportunities/[id]/page.tsx")).toContain("(await quotesReady()) ? await loadQuotes");
    expect(src("src/app/(app)/clients/[id]/page.tsx")).toContain("(await quotesReady()) ? await loadQuotes");
    expect(src("src/app/(app)/tenders/[id]/page.tsx")).toContain("staff && data.opportunity && (await quotesReady())");
    expect(src("src/app/(app)/crm/page.tsx")).toContain("(await quotesReady()) ?");
    expect(src("src/components/layout/search.tsx")).toContain('supabase.rpc("search_quotes"');
  });
  it("help and What's new", () => {
    expect(WHATS_NEW.find((w) => w.id === "2027-01-08-quotes-builder")).toMatchObject({ id: "2027-01-08-quotes-builder", help: "/help#quotes", minRole: "manager" });
    expect(HELP_TOPICS.some((t) => t.id === "quotes")).toBe(true);
  });
});
