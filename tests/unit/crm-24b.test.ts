import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createActions, type Access } from "@/components/layout/nav-items";
import { isCrmPermission, MODULE_SCOPES, PERMISSIONS, scopeText } from "@/lib/access/model";
import { AUDIT_ENTITIES, describeAudit } from "@/lib/audit";
import { TIMELINE_FILTERS, TIMELINE_KINDS } from "@/lib/crm";
import { HELP_TOPICS } from "@/lib/help";
import {
  LOST_REASONS,
  OPEN_STAGES,
  STAGES,
  WON_REASONS,
  applyFilters,
  csvCell,
  defaultProbability,
  euro,
  forecast,
  marginPct,
  nextActionState,
  nextStage,
  oppRef,
  parseFilters,
  toCsv,
  type ExportRow,
  type Opportunity,
  type Pricing,
} from "@/lib/opportunities";
import { KIND_LABEL } from "@/lib/palette";
import { SEARCH_GROUPS } from "@/lib/search";
import { convertSchema, moveStageSchema, opportunitySchema, pricingSchema } from "@/lib/validation/opportunities";
import { WHATS_NEW } from "@/lib/whats-new";
import { ATTENTION_KINDS, ATTENTION_RULES, WORK_TYPE_LABEL } from "@/lib/work";

const src = (f: string) => readFileSync(f, "utf8");
const MIG_FILE = "supabase/migrations/20270127000077_opportunities.sql";
const MIG = src(MIG_FILE);
const ROLLBACK = "supabase/rollbacks/20270127000077_opportunities.sql";
const U1 = "11111111-1111-4111-8111-111111111111";
const U2 = "22222222-2222-4222-8222-222222222222";
const C1 = "33333333-3333-4333-8333-333333333333";

const opp = (o: Partial<Opportunity>): Opportunity =>
  ({
    id: o.id ?? crypto.randomUUID(),
    number: 1,
    title: "CCTV upgrade",
    stage: "lead",
    category_id: null,
    source: null,
    customer_id: null,
    site_id: null,
    contact_id: null,
    prospect_name: "Prospect Ltd",
    prospect_contact: null,
    prospect_phone: null,
    prospect_email: null,
    owner_id: U1,
    team_id: null,
    probability: 10,
    expected_close: null,
    next_action: null,
    next_action_at: null,
    published_estimate: null,
    outcome_reason: null,
    outcome_note: null,
    closed_at: null,
    notes: null,
    project_id: null,
    ticket_id: null,
    converted_at: null,
    created_by: U1,
    created_at: "2027-01-01T10:00:00Z",
    updated_at: "2027-01-01T10:00:00Z",
    ...o,
  }) as Opportunity;

describe("Stages (Prompt 24B)", () => {
  it("Lead → Enquiry → Survey → Quote → Negotiation, then Won or Lost", () => {
    expect(STAGES.map((s) => s.key)).toEqual(["lead", "enquiry", "survey", "quote", "negotiation", "won", "lost"]);
    expect(OPEN_STAGES).toEqual(["lead", "enquiry", "survey", "quote", "negotiation"]);
    expect(nextStage("lead")).toBe("enquiry");
    expect(nextStage("quote")).toBe("negotiation");
    // Won / lost need a reason, so the board never moves into them in one tap.
    expect(nextStage("negotiation")).toBeNull();
    expect(nextStage("won")).toBeNull();
  });
  it("the default probability matches the database's", () => {
    const sql = /app\.opportunity_default_probability[\s\S]*?\$\$([\s\S]*?)\$\$/.exec(MIG)![1];
    for (const s of STAGES) if (s.key !== "lost") expect(sql).toMatch(new RegExp(`'${s.key}' then ${defaultProbability(s.key)}\\b`));
    expect(sql).toMatch(/else 0 end/);
    expect(defaultProbability("lost")).toBe(0);
  });
  it("won and lost reasons are the database's lists", () => {
    for (const r of [...WON_REASONS, ...LOST_REASONS]) expect(MIG).toContain(`'${r.value}'`);
  });
  it("OPP-n and euro amounts", () => {
    expect(oppRef(12)).toBe("OPP-12");
    expect(euro(48500)).toMatch(/€48,500/);
    expect(euro(null)).toBe("—");
  });
});

describe("Pipeline filters (from the address)", () => {
  it("keeps only values it understands", () => {
    expect(parseFilters({ owner: "me", stage: "open", category: "fire_alarm", from: "2027-01-01", to: "nope", q: "  hotel " })).toEqual({
      owner: "me",
      stage: "open",
      category: "fire_alarm",
      from: "2027-01-01",
      q: "hotel",
    });
    expect(parseFilters({ owner: "x'; drop", team: "not-a-uuid", stage: "bogus" })).toEqual({});
    // Category ids may have digits (the database allows [a-z0-9_]).
    expect(parseFilters({ category: "zone2_hvac" }).category).toBe("zone2_hvac");
  });
  it("owner, team, category, stage, close dates and search", () => {
    const a = opp({ number: 1, owner_id: U1, category_id: "cctv", stage: "quote", expected_close: "2027-02-10", customer_id: C1 });
    const b = opp({ number: 2, owner_id: U2, team_id: U2, stage: "won", expected_close: "2027-03-01" });
    const c = opp({ number: 3, owner_id: U1, stage: "lead", title: "Fire alarm" });
    const all = [a, b, c];
    expect(applyFilters(all, { owner: "me" }, U1)).toEqual([a, c]);
    expect(applyFilters(all, { team: U2 }, U1)).toEqual([b]);
    expect(applyFilters(all, { category: "cctv" }, U1)).toEqual([a]);
    expect(applyFilters(all, { stage: "open" }, U1)).toEqual([a, c]);
    expect(applyFilters(all, { stage: "closed" }, U1)).toEqual([b]);
    expect(applyFilters(all, { from: "2027-02-01", to: "2027-02-28" }, U1)).toEqual([a]);
    expect(applyFilters(all, { q: "opp-2" }, U1)).toEqual([b]);
    expect(applyFilters(all, { q: "harbour" }, U1, { [C1]: "Harbour Hotels" })).toEqual([a]);
  });
});

describe("Forecast: only values the viewer may see", () => {
  it("sums open, weighted and won from the pricing rows returned, and counts the hidden ones", () => {
    const a = opp({ id: "a", stage: "quote", probability: 40 });
    const b = opp({ id: "b", stage: "negotiation", probability: 80 });
    const c = opp({ id: "c", stage: "won", probability: 100 });
    const d = opp({ id: "d", stage: "lead", probability: 10 }); // no pricing row for this viewer
    const e = opp({ id: "e", stage: "lost", probability: 0 });
    const pricing: Record<string, Pick<Pricing, "value">> = { a: { value: "10000.00" }, b: { value: 5000 }, c: { value: 20000 } };
    const f = forecast([a, b, c, d, e], pricing);
    expect(f.open).toBe(15000);
    expect(f.weighted).toBe(8000);
    expect(f.won).toBe(20000);
    // d is hidden (no grant or no value); a lost one without a value isn't counted as hidden.
    expect(f.hidden).toBe(1);
    expect(f.count).toBe(5);
    expect(f.byStage.quote).toEqual({ count: 1, value: 10000 });
  });
  it("nothing visible: all zero, all hidden", () => {
    const f = forecast([opp({ id: "x" }), opp({ id: "y", stage: "survey" })], {});
    expect([f.open, f.weighted, f.won, f.hidden]).toEqual([0, 0, 0, 2]);
  });
  it("the pipeline sums pricing from the database's RLS rows, never a value on the opportunity itself", () => {
    const page = src("src/lib/data/opportunities.ts");
    expect(page).toMatch(/from\("crm_opportunity_pricing"\)/);
    // The opportunity columns carry no internal value.
    expect(/OPP_COLS =\s*"([^"]+)"/.exec(page)![1]).not.toMatch(/\bvalue\b|\bcost\b|\bmargin\b/);
  });
  it("margin %", () => {
    expect(marginPct(10000, 7500)).toBe(25);
    expect(marginPct(null, 100)).toBeNull();
    expect(marginPct(0, 0)).toBeNull();
  });
});

describe("Next action (Malta day)", () => {
  const now = Date.parse("2027-01-04T10:00:00Z"); // 11:00 in Malta
  it("overdue, today, later", () => {
    expect(nextActionState(null, now)).toBe("none");
    expect(nextActionState("2027-01-04T09:00:00Z", now)).toBe("overdue");
    expect(nextActionState("2027-01-04T21:00:00Z", now)).toBe("today"); // 22:00 Malta
    expect(nextActionState("2027-01-04T23:30:00Z", now)).toBe("later"); // 00:30 the next day in Malta
  });
});

describe("Validation", () => {
  it("a client or a prospect's name; site only with a client", () => {
    expect(opportunitySchema.safeParse({ title: "X", category_id: "", source: "", customer_id: "", site_id: "", contact_id: "", owner_id: "", team_id: "", expected_close: "" }).success).toBe(false);
    expect(opportunitySchema.safeParse({ title: "X", category_id: "", source: "", customer_id: "", site_id: "", contact_id: "", owner_id: "", team_id: "", expected_close: "", prospect_name: "New Co" }).success).toBe(true);
    expect(opportunitySchema.safeParse({ title: "X", category_id: "", source: "", customer_id: "", site_id: U1, contact_id: "", owner_id: "", team_id: "", expected_close: "", prospect_name: "New Co" }).success).toBe(false);
  });
  it("won and lost need a reason from the right list", () => {
    expect(moveStageSchema.safeParse({ id: U1, stage: "won" }).success).toBe(false);
    expect(moveStageSchema.safeParse({ id: U1, stage: "won", reason: "lost_to_competitor" }).success).toBe(false);
    expect(moveStageSchema.safeParse({ id: U1, stage: "won", reason: "relationship" }).success).toBe(true);
    expect(moveStageSchema.safeParse({ id: U1, stage: "lost", reason: "price" }).success).toBe(true);
    expect(moveStageSchema.safeParse({ id: U1, stage: "survey" }).success).toBe(true);
  });
  it("euro amounts: €, commas and spaces are fine; negatives aren't; cost needs a value", () => {
    const p = pricingSchema.safeParse({ opportunity_id: U1, value: "€ 48,500.50", cost: "30000", discount_pct: "5" });
    expect(p.success && p.data.value).toBe(48500.5);
    expect(pricingSchema.safeParse({ opportunity_id: U1, value: "-5", cost: "", discount_pct: 0 }).success).toBe(false);
    expect(pricingSchema.safeParse({ opportunity_id: U1, value: "", cost: "100", discount_pct: 0 }).success).toBe(false);
    expect(pricingSchema.safeParse({ opportunity_id: U1, value: "100", cost: "", discount_pct: 101 }).success).toBe(false);
  });
  it("convert: each part is optional and named", () => {
    expect(convertSchema.safeParse({ id: U1, site: null, project: { name: "" }, ticket: null }).success).toBe(false);
    expect(convertSchema.safeParse({ id: U1, site: { name: "Hotel" }, project: null, ticket: null }).success).toBe(true);
  });
});

describe("CSV export", () => {
  const row = (o: Partial<ExportRow>): ExportRow => ({ ...opp({}), customer: null, owner: "Mark", category: null, team: null, ...o });
  it("guards against spreadsheet formulas and quotes properly", () => {
    expect(csvCell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(csvCell("+1")).toBe("'+1");
    expect(csvCell('say "hi", ok')).toBe('"say ""hi"", ok"');
    expect(csvCell(null)).toBe("");
  });
  it("pricing columns only when pricing is passed", () => {
    const rows = [row({ id: "a", number: 7, title: "Lifts" })];
    const without = toCsv(rows, null);
    expect(without.startsWith("\uFEFF")).toBe(true);
    expect(without).not.toMatch(/Value excl\. VAT/);
    const withP = toCsv(rows, { a: { opportunity_id: "a", value: 900, cost: 600, margin: 300, discount_pct: 0, approval: "not_needed", approval_note: null, approved_by: null, approved_at: null } as Pricing });
    expect(withP).toMatch(/Value excl\. VAT \(EUR\)/);
    expect(withP.split("\r\n")[1]).toBe("OPP-7,Lifts,Prospect Ltd,Lead,,Mark,,10,,,,900,600,300,0,No discount to approve");
  });
  it("the download goes through the database (visible + export grant, audited)", () => {
    const route = src("src/app/api/crm/opportunities/export/route.ts");
    expect(route).toMatch(/rpc\("crm_opportunity_export"/);
    expect(route).toMatch(/getModuleLevel\(profile, "crm"\)/);
    expect(route).toMatch(/Cache-Control": "no-store"/);
    expect(route).not.toMatch(/admin\.ts|createAdminClient/);
    expect(MIG).toMatch(/perform app\.audit\('exported', 'opportunity export'/);
  });
});

describe("Migration 0077 and its rollback", () => {
  it("RLS on every new table, pricing only by grant", () => {
    for (const t of ["crm_opportunities", "crm_opportunity_pricing", "crm_opportunity_events"]) expect(MIG).toMatch(new RegExp(`alter table public\\.${t} enable row level security`));
    const pricingSelect = /create policy[^;]*on public\.crm_opportunity_pricing for select[^;]*;/.exec(MIG)![0];
    expect(pricingSelect).toMatch(/pricing\.view/);
  });
  it("tender-only / external never see opportunities (CRM required)", () => {
    expect(/function app\.opportunity_visible[\s\S]*?\$\$([\s\S]*?)\$\$/.exec(MIG)![1]).toMatch(/app\.has_crm\(\)/);
  });
  it("conversion is guarded against doing it twice", () => {
    expect(MIG).toMatch(/for update/);
    expect(MIG).toMatch(/already converted into a project/);
    expect(MIG).toMatch(/create unique index[^;]*\(project_id\)/);
    expect(MIG).toMatch(/create unique index[^;]*\(ticket_id\)/);
  });
  it("the rollback exists, refuses with data, and restores search and the timeline", () => {
    expect(existsSync(ROLLBACK)).toBe(true);
    const rb = src(ROLLBACK);
    expect(rb).toMatch(/Opportunity data would be lost/);
    expect(rb).toMatch(/create or replace function public\.search_all/);
    expect(rb).toMatch(/create or replace function public\.crm_timeline/);
    expect(rb).toMatch(/drop table public\.crm_opportunities;/);
    expect(existsSync(MIG_FILE)).toBe(true);
  });
});

describe("Before 0077 nothing changes", () => {
  it("the Pipeline keeps its placeholder, readiness uses a GET", () => {
    const page = src("src/app/(app)/crm/page.tsx");
    expect(page).toMatch(/pipelineReady\(\)/);
    expect(page).toMatch(/CrmPlaceholder/);
    const data = src("src/lib/data/opportunities.ts");
    expect(data).toMatch(/from\("crm_opportunities"\)\.select\("id"\)\.limit\(1\)/);
    expect(data).not.toMatch(/head: true/);
  });
  it("My Work, Needs attention and Inbox skip opportunities quietly when the table isn't there", () => {
    const work = src("src/lib/data/work.ts");
    expect(work.match(/notYet\(r\.error\)/g)?.length).toBeGreaterThanOrEqual(3);
  });
  it("Client 360 only offers New opportunity / the chip once it's in", () => {
    const c = src("src/components/crm/client-crm.tsx");
    expect(c).toMatch(/pipeline \|\| f\.key !== "opportunities"/);
    expect(c).toMatch(/\{pipeline && \(/);
  });
});

describe("Opportunity pages", () => {
  it("server actions: staff, CRM editor, Zod first; no admin client", () => {
    const a = src("src/app/(app)/crm/opportunities/actions.ts");
    expect(a.startsWith('"use server"')).toBe(true);
    expect(a).toMatch(/requireActiveProfile\(\)/);
    expect(a).not.toMatch(/supabase\/admin/);
    for (const fn of ["saveOpportunity", "moveStage", "setNextAction", "savePricing", "decideDiscount", "convertOpportunity"]) {
      const body = new RegExp(`export async function ${fn}[\\s\\S]*?\\n}`).exec(a)![0];
      expect(body).toMatch(/crmEditor\(\)/);
      expect(body).toMatch(/safeParse/);
    }
    expect(/export async function deleteOpportunity[\s\S]*?\n}/.exec(a)![0]).toMatch(/me\.role !== "admin"/);
    // "use server" files export only async functions.
    expect(a.match(/^export (?!async function|type )/gm)).toBeNull();
  });
  it("pricing is hidden without a grant", () => {
    const v = src("src/components/crm/opportunity-view.tsx");
    expect(v).toMatch(/!rights\.pricing_view && !rights\.pricing_edit/);
    expect(v).toMatch(/data-pricing="hidden"/);
  });
  it("mobile: the board is one stage at a time below md; buttons keep size sm (44px on phones)", () => {
    const p = src("src/components/crm/pipeline-view.tsx");
    expect(p).toMatch(/md:hidden/);
    expect(p).toMatch(/hidden gap-3 md:grid md:grid-cols-5/);
    for (const f of ["src/components/crm/pipeline-view.tsx", "src/components/crm/opportunity-view.tsx", "src/components/crm/opportunity-dialog.tsx"]) expect(src(f)).not.toMatch(/className="[^"]*\bh-(8|9|10)\b/);
  });
});

describe("Integrations", () => {
  it("search, palette, timeline, work, attention, create", () => {
    expect(SEARCH_GROUPS.some((g) => g.kinds.includes("opportunity"))).toBe(true);
    expect(KIND_LABEL.opportunity).toBe("Opportunity");
    expect(TIMELINE_KINDS.opportunity).toBe("Opportunity");
    expect(TIMELINE_FILTERS.find((f) => f.key === "opportunities")?.kinds).toEqual(["opportunity"]);
    expect(WORK_TYPE_LABEL.opportunity).toBe("Opportunity");
    expect(ATTENTION_KINDS.some((k) => k.key === "stale-opportunity")).toBe(true);
    expect(ATTENTION_RULES["stale-opportunity"]).toMatch(/expected close/);
    const crm: Access = { role: "manager", crm: true };
    expect(createActions(crm, { desktop: true }).find((a) => a.key === "opportunity")?.href).toBe("/crm?new=1");
    expect(createActions(crm, { pathname: `/clients/${C1}` }).find((a) => a.key === "opportunity")?.href).toBe(`/crm?new=1&client=${C1}`);
    expect(createActions({ role: "manager" }, { desktop: true }).some((a) => a.key === "opportunity")).toBe(false);
  });
  it("search and the timeline never carry a price", () => {
    const timeline = /select o\.created_at, 'opportunity'[\s\S]*?from public\.crm_opportunities o/.exec(MIG)![0];
    expect(timeline).not.toMatch(/pricing|value/);
    const search = /select 'opportunity', o\.id::text[\s\S]*?from public\.crm_opportunities o/.exec(MIG)![0];
    expect(search).not.toMatch(/pricing|\.value/);
  });
  it("access rights: opportunity permissions, All opportunities, never for tender-only", () => {
    // 0080 adds the quote permissions and cost.view — CRM only too.
    expect(PERMISSIONS.filter((p) => isCrmPermission(p.key)).map((p) => p.key)).toEqual(["opportunity.view", "opportunity.edit", "opportunity.export", "quote.edit", "quote.approve", "quote.send", "quote.export", "cost.view"]);
    expect(MODULE_SCOPES.map((m) => m.id)).toEqual(["tenders", "opportunities", "quotes"]);
    expect(scopeText("module", "opportunities")).toBe("All opportunities");
    expect(scopeText("module", "tenders")).toBe("All tenders");
    for (const p of ["opportunity.view", "opportunity.edit", "opportunity.export"]) expect(MIG).toContain(`'${p}'`);
    expect(src("src/components/access/access-form.tsx")).toMatch(/limited \? PERMISSIONS\.filter\(\(p\) => !isCrmPermission/);
  });
  it("audit log wording", () => {
    for (const e of ["opportunity", "opportunity pricing", "opportunity export"]) expect(AUDIT_ENTITIES.some((x) => x.value === e)).toBe(true);
    expect(describeAudit({ action: "updated", entity: "opportunity", title: "OPP-3 · Lifts", changes: { stage: ["quote", "won"] } })).toBe("changed opportunity “OPP-3 · Lifts”: stage Quote → Won");
    expect(describeAudit({ action: "exported", entity: "opportunity export", title: "4 opportunities", changes: { pricing: true } })).toBe("exported 4 opportunities with pricing");
  });
  it("help and what's new", () => {
    // Near the top (24C's Tender Inbox entry is above it).
    const i = WHATS_NEW.findIndex((w) => w.id === "2027-01-04-pipeline");
    expect(i).toBeLessThan(6);
    expect(WHATS_NEW[i].help).toBe("/help#pipeline");
    expect(HELP_TOPICS.some((t) => t.id === "pipeline")).toBe(true);
  });
});
