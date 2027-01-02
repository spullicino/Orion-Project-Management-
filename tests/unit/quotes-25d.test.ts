import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { HELP_TOPICS } from "@/lib/help";
import { csvCell, materialCandidates, milestonesCsv, toInvoice, variationTitle, WON_REASONS, type ContractMilestone } from "@/lib/quote-contract";
import { createMaterialSchema } from "@/lib/validation/materials";
import { draftCloseSchema, milestoneSetSchema, variationSchema, winConvertSchema } from "@/lib/validation/quotes";
import { WHATS_NEW } from "@/lib/whats-new";

const src = (f: string) => readFileSync(f, "utf8");
const MIG = src("supabase/migrations/20270202000083_quote_contracts.sql");
const RB = src("supabase/rollbacks/20270202000083_quote_contracts.sql");
const M82 = src("supabase/migrations/20270201000082_quote_responses.sql");
const fn = (sql: string, name: string) => {
  const i = sql.indexOf(`function ${name}(`);
  expect(i, name).toBeGreaterThan(-1);
  return sql.slice(i, sql.indexOf("\n$$;", i));
};
const Q = "11111111-1111-4111-8111-111111111111";
const P = "22222222-2222-4222-8222-222222222222";

const ms = (over: Partial<ContractMilestone>): ContractMilestone =>
  ({ id: "m", position: 1, label: "Deposit", pct: 30, trigger: "on_acceptance", due_date: null, status: "pending", due: false, change_id: null, ...over }) as ContractMilestone;

describe("25D — helpers", () => {
  it("left to invoice: sums what isn't invoiced, in cents; unknown without amounts", () => {
    const list = [ms({ id: "a", excl: 5932.5, vat: 1067.85, incl: 7000.35, status: "invoiced" }), ms({ id: "b", excl: 7910, vat: 1423.8, incl: 9333.8 }), ms({ id: "c", excl: 5932.5, vat: 1067.85, incl: 7000.35, status: "ready" })];
    expect(toInvoice(list)).toEqual({ excl: 13842.5, vat: 2491.65, incl: 16334.15 });
    expect(toInvoice([ms({})])).toBeNull();
  });

  it("material candidates: only material and equipment with a quantity, in the accepted options", () => {
    const lines = [
      { id: "1", kind: "material", qty: 4, option: "Base" },
      { id: "2", kind: "labour", qty: 10, option: "Base" },
      { id: "3", kind: "equipment", qty: 1, option: "Extra storage" },
      { id: "4", kind: "material", qty: 2, option: "Wireless" },
      { id: "5", kind: "material", qty: null, option: "Base" },
      { id: "6", kind: "material", qty: 0, option: "Base" },
    ];
    expect(materialCandidates(lines, ["Base", "Extra storage"]).map((l) => l.id)).toEqual(["1", "3"]);
  });

  it("CSV: safe cells, header, BOM and CRLF", () => {
    expect(csvCell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(csvCell("+1")).toBe("'+1");
    expect(csvCell(-5)).toBe("-5");
    expect(csvCell('a "b", c')).toBe('"a ""b"", c"');
    expect(csvCell(null)).toBe("");
    const csv = milestonesCsv([
      { quote: "QUO-1002", variation: null, client: "Acme", project: "P-1", milestone: "Deposit", pct: 30, trigger: "on_acceptance", due_date: null, due: true, status: "ready", invoice_ref: null, excl: 5932.5, vat: 1067.85, incl: 7000.35 },
    ]);
    expect(csv.startsWith("\uFEFFQuote,Variation,Client,Project,Milestone")).toBe(true);
    expect(csv).toContain("\r\nQUO-1002,,Acme,P-1,Deposit,30,");
    expect(csv).toContain("Ready to invoice");
    expect(csv.endsWith("\r\n")).toBe(true);
    expect(variationTitle(2, "QUO-1002")).toBe("VO-2 to QUO-1002");
    expect(WON_REASONS.map((r) => r.value)).toEqual(["price", "relationship", "quality", "speed", "technical", "other"]);
  });
});

describe("25D — validation", () => {
  it("win & convert: a reason, not both new and linked project, materials need a project", () => {
    expect(winConvertSchema.safeParse({ quote_id: Q }).success).toBe(false);
    expect(winConvertSchema.safeParse({ quote_id: Q, reason: "price" }).success).toBe(true);
    const both = winConvertSchema.safeParse({ quote_id: Q, reason: "price", project: { name: "X" }, link_project: P });
    expect(both.success ? "" : both.error.issues[0].message).toBe("Make a new project or link one, not both");
    const mats = winConvertSchema.safeParse({ quote_id: Q, reason: "price", materials: [P] });
    expect(mats.success ? "" : mats.error.issues[0].message).toBe("Make or link a project for the materials");
    expect(winConvertSchema.safeParse({ quote_id: Q, reason: "price", link_project: P, materials: [P] }).success).toBe(true);
  });

  it("milestones, variations, drafts", () => {
    const inv = milestoneSetSchema.safeParse({ id: Q, status: "invoiced" });
    expect(inv.success ? "" : inv.error.issues[0].message).toBe("Add the invoice number from the accounts system");
    expect(milestoneSetSchema.safeParse({ id: Q, status: "invoiced", invoice_ref: "INV-204" }).success).toBe(true);
    expect(milestoneSetSchema.safeParse({ id: Q, status: "paid" }).success).toBe(false);
    expect(variationSchema.safeParse({ quote_id: Q }).success).toBe(true);
    expect(draftCloseSchema.parse({ id: Q })).toMatchObject({ id: Q, request_id: null });
    expect(createMaterialSchema.safeParse({ id: Q, project_id: P, items: [{ name: "Cable", quantity: 2, unit: "pcs" }], quote_draft_id: P }).success).toBe(true);
  });
});

describe("25D — migration 0083 and its rollback", () => {
  it("new tables: RLS on, nothing for signed-in users directly, service role only", () => {
    for (const t of ["quote_contracts", "quote_contract_changes", "quote_contract_milestones", "quote_material_drafts"]) {
      expect(MIG).toContain(`create table public.${t}`);
      expect(MIG).toContain(`alter table public.${t} enable row level security`);
      expect(MIG).toMatch(new RegExp(`revoke all on [^;]*public\\.${t}[^;]*from public, anon, authenticated`));
      expect(MIG).toMatch(new RegExp(`grant all on [^;]*public\\.${t}[^;]*to service_role`));
      expect(RB).toContain(`drop table if exists public.${t}`);
    }
  });

  it("what the client agreed is locked", () => {
    expect(MIG).toContain("What the client agreed can''t be deleted");
    expect(MIG).toContain("What the client agreed can''t be changed");
    expect(fn(MIG, "public.quote_contract_make")).toContain("accepted");
  });

  it("win & convert runs as the person (their rights decide what's made); the rest check rights first", () => {
    const win = fn(MIG, "public.quote_win_convert");
    expect(win).toMatch(/security invoker/);
    expect(win).toContain("crm_convert_opportunity");
    const make = fn(MIG, "public.quote_contract_make");
    expect(make).toMatch(/quote_editable|app\.quote_editable/);
    expect(make).toContain("opportunity_editable");
    expect(fn(MIG, "public.quote_milestone_set")).toContain("You can''t change milestones on this contract");
    expect(fn(MIG, "public.quote_milestones_export")).toContain("pricing");
    expect(fn(MIG, "public.material_draft_close")).toContain("can_edit_project");
    expect(fn(MIG, "public.project_material_drafts")).toContain("can_edit_project");
  });

  it("no cost or supplier in drafts, exports or the contract; money only with pricing", () => {
    for (const f of ["public.quote_contract_finish", "public.project_material_drafts", "public.quote_milestones_export", "public.quote_contract_for"]) {
      const body = fn(MIG, f);
      expect(body, f).not.toMatch(/unit_cost|quote_line_costs|supplier/);
    }
    expect(fn(MIG, "public.quote_contract_for")).toMatch(/pricing/);
  });

  it("a lost or elsewhere-won opportunity closes the link", () => {
    expect(MIG).toContain("This quotation is no longer open — please contact us");
    expect(MIG).toContain("crm_opportunities_quotes_closed");
  });

  it("rollback: refuses once contracts or variations exist, restores 0082 exactly, in one transaction", () => {
    expect(RB.trimStart().startsWith("--")).toBe(true);
    expect(RB).toMatch(/^begin;/m);
    expect(RB).toMatch(/^commit;/m);
    expect(RB).toMatch(/raise exception/);
    expect(RB).toContain("variation_of is not null");
    expect(fn(RB, "app.quote_link_answerable")).toBe(fn(M82, "app.quote_link_answerable"));
    expect(RB).toContain("notify pgrst, 'reload schema'");
  });

  it("the app copes before 0083", () => {
    const data = src("src/lib/data/quotes.ts");
    expect(data).toContain("contractsReady: !contract.error");
    expect(data).toContain("variations.error ? []");
    expect(src("src/app/(app)/crm/quotes/contract-actions.ts")).toContain("Run database update 0083 first");
    expect(src("src/app/(app)/projects/[projectId]/materials/page.tsx")).toContain("r.error ? []");
  });
});

describe("25D — the app", () => {
  it("actions: checks first, no refresh that would close the result", () => {
    const a = src("src/app/(app)/crm/quotes/contract-actions.ts");
    expect(a.startsWith('"use server"')).toBe(true);
    const body = (name: string) => a.slice(a.indexOf(`export async function ${name}(`), a.indexOf("\nexport async function", a.indexOf(`export async function ${name}(`) + 1));
    for (const n of ["winConvert", "setMilestone", "createVariation"]) expect(body(n)).toMatch(/crmEditor\(\)[\s\S]*safeParse/);
    expect(body("winConvert")).not.toContain("revalidatePath(");
    expect(body("setMilestone")).not.toContain("revalidatePath(");
    expect(body("closeMaterialDraft")).toContain("requireActiveProfile");
  });

  it("CSV route: signed in with CRM, no-store, noindex", () => {
    const r = src("src/app/api/quotes/milestones/[contract]/route.ts");
    expect(r).toContain("quote_milestones_export");
    expect(r).toContain("no-store");
    expect(r).toMatch(/X-Robots-Tag/i);
    expect(r).toMatch(/requireActiveProfile|getCurrentProfile/);
  });

  it("the quote page: Confirm win & convert, the contract, variations; declined links to Lost", () => {
    const b = src("src/components/crm/quote-builder.tsx");
    expect(b).toContain("<WinConvertButton");
    expect(b).toContain("<ContractCard");
    expect(b).toContain("<VariationBanner");
    expect(src("src/components/crm/quote-answers.tsx")).toContain("?close=lost");
    expect(src("src/app/(app)/crm/opportunities/[id]/page.tsx")).toContain('sp.close === "lost"');
    const c = src("src/components/crm/quote-contract.tsx");
    expect(c).toContain("/api/quotes/milestones/");
    expect(c).toContain("c.rights.manage");
    expect(c).toContain("c.rights.export");
    expect(c).toMatch(/c\.money &&/);
    expect(c).not.toMatch(/unit_cost|supplier/);
  });

  it("material drafts: reviewed in the usual form, marked used after the request is made, via the outbox", () => {
    expect(src("src/components/materials/materials-view.tsx")).toContain("quoteDraftId: d.id");
    expect(src("src/components/materials/material-form.tsx")).toContain("quote_draft_id: start.quoteDraftId");
    expect(src("src/lib/offline/sync.ts")).toContain("quote_draft_id: item.quote_draft_id");
    expect(src("src/app/(app)/materials/actions.ts")).toContain('rpc("material_draft_close"');
    expect(src("src/components/materials/quote-material-drafts.tsx")).not.toMatch(/price|cost|supplier/i);
  });

  it("help and What's new", () => {
    expect(WHATS_NEW[0]).toMatchObject({ id: "2027-01-11-quotes-contracts", help: "/help#quotes", minRole: "manager" });
    const quotes = HELP_TOPICS.find((t) => t.id === "quotes")!;
    const g = quotes.guides.find((s) => s.title === "Win, convert, milestones and variations");
    expect(g?.steps.join(" ")).toContain("Confirm win & convert");
    expect(g?.steps.join(" ")).toContain("never makes invoices");
  });
});
