import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { AUDIT_ENTITIES, describeAudit } from "@/lib/audit";
import { HELP_TOPICS } from "@/lib/help";
import { categoryOf, CATEGORIES } from "@/lib/notify-model";
import { KIND_LABEL } from "@/lib/palette";
import { SEARCH_GROUPS } from "@/lib/search";
import {
  applyInboxFilters,
  byDeadline,
  deadlineState,
  fieldForHeader,
  IMPORT_LIMIT,
  nextDeadline,
  parseCsv,
  parseImport,
  parseInboxFilters,
  relativeDays,
  safeFileName,
  summarise,
  tenderAttention,
  tenderRef,
  type Tender,
} from "@/lib/tenders";
import { ATTENTION_KINDS, ATTENTION_RULES, WORK_TYPE_LABEL } from "@/lib/work";
import { WHATS_NEW } from "@/lib/whats-new";
import { importSchema, rejectSchema, statusSchema, tenderPricingSchema, tenderSchema } from "@/lib/validation/tenders";

const src = (p: string) => readFileSync(p, "utf8");
const MIG = src("supabase/migrations/20270128000078_tender_inbox.sql");
const RB = src("supabase/rollbacks/20270128000078_tender_inbox.sql");
const NOW = Date.parse("2027-03-01T10:00:00Z"); // Monday 1 March 2027, 11:00 in Malta
const H = 3_600_000;

const tender = (o: Partial<Tender>): Tender => ({
  id: "t",
  number: 1,
  source: "epps",
  reference: "CT 2027/001",
  authority: null,
  customer_id: null,
  project_id: null,
  title: "CCTV",
  category_id: null,
  published_estimate: null,
  published_on: null,
  clarification_deadline: null,
  submission_deadline: null,
  url: null,
  documents: [],
  fit_score: null,
  fit_reason: null,
  status: "new",
  reject_reason: null,
  decision_note: null,
  decided_by: null,
  decided_at: null,
  cancelled_at: null,
  owner_id: null,
  backup_id: null,
  approver_id: null,
  team_id: null,
  opportunity_id: null,
  changed_fields: {},
  changed_at: null,
  update_count: 0,
  created_at: "2027-02-01T00:00:00Z",
  updated_at: "2027-02-01T00:00:00Z",
  ...o,
});

describe("Prompt 24C — reading an import", () => {
  it("CSV: header names in plain words, quotes, commas and line breaks in cells, semicolons or tabs", () => {
    expect(parseCsv('a,b\n"x, y","say ""hi""\nthere"\n')).toEqual([["a", "b"], ["x, y", 'say "hi"\nthere']]);
    expect(parseCsv("a;b\r\n1;2")).toEqual([["a", "b"], ["1", "2"]]);
    expect(parseCsv("a\tb\n1\t2")).toEqual([["a", "b"], ["1", "2"]]);
    expect(fieldForHeader("Contracting Authority")).toBe("authority");
    expect(fieldForHeader("Closing date")).toBe("deadline");
    expect(fieldForHeader("Estimated value (excl. VAT)")).toBe("estimate");
    expect(fieldForHeader("Tender No.")).toBe("reference");
    expect(fieldForHeader("Colour")).toBeNull();
    const p = parseImport(`Tender No.,Title,Contracting Authority,Closing date,Colour,Documents,Documents
CT 2027/012,"CCTV, car park",Ministry for Health,10/03/2027 12:00,red,https://a.test/1,https://a.test/2
,Empty reference row,,,,,`);
    expect(p.problem).toBeNull();
    expect(p.ignored).toEqual(["Colour"]);
    expect(p.rows[0]).toEqual({ reference: "CT 2027/012", title: "CCTV, car park", authority: "Ministry for Health", deadline: "10/03/2027 12:00", documents: "https://a.test/1 | https://a.test/2" });
    expect(p.rows[1]).toEqual({ title: "Empty reference row" }); // the preview says what's wrong with it
    expect(parseImport("Title\nx").problem).toMatch(/No reference column/);
    expect(parseImport("   ").problem).toMatch(/Paste the list/);
  });

  it("JSON: a list, or {tenders: [...]}; document links kept; too many refused", () => {
    const j = parseImport(JSON.stringify({ tenders: [{ ref: "A1", title: "Lifts", estimate: 48500, documents: [{ name: "Spec", url: "https://x.test/s.pdf" }, "https://x.test/b.pdf"], extra: 1 }] }));
    expect(j.problem).toBeNull();
    expect(j.rows).toEqual([{ reference: "A1", title: "Lifts", estimate: "48500", documents: "https://x.test/s.pdf | https://x.test/b.pdf" }]);
    expect(j.ignored).toEqual(["extra"]);
    expect(parseImport("[{").problem).toMatch(/valid JSON/);
    expect(parseImport('{"x": 1}').problem).toMatch(/Expected a list/);
    const many = JSON.stringify(Array.from({ length: IMPORT_LIMIT + 1 }, (_, i) => ({ reference: `R${i}`, title: "t" })));
    expect(parseImport(many).problem).toMatch(/At most 500/);
    expect(summarise([{ action: "new" }, { action: "new" }, { action: "error" }])).toEqual({ new: 2, updated: 0, unchanged: 0, cancelled: 0, error: 1 });
  });

  it("validation: a reference and title, real links, a reasoned rejection, pricing in euro", () => {
    expect(tenderSchema.safeParse({ reference: " ", title: "x" }).success).toBe(false);
    expect(tenderSchema.safeParse({ reference: "A", title: "x", url: "javascript:alert(1)" }).success).toBe(false);
    expect(tenderSchema.safeParse({ reference: "A", title: "x", fit_score: "120" }).success).toBe(false);
    const ok = tenderSchema.parse({ reference: "A", title: "x", published_estimate: "€48,500", submission_deadline: "2027-03-10T12:00", url: "" });
    expect(ok).toMatchObject({ published_estimate: 48500, submission_deadline: "2027-03-10T12:00", url: null, source: "epps" });
    expect(rejectSchema.safeParse({ id: "00000000-0000-4000-8000-000000000001", reason: "" }).success).toBe(false);
    expect(rejectSchema.safeParse({ id: "00000000-0000-4000-8000-000000000001", reason: "no_capacity" }).success).toBe(true);
    expect(statusSchema.safeParse({ id: "00000000-0000-4000-8000-000000000001", status: "accepted" }).success).toBe(false); // only through Accept
    expect(tenderPricingSchema.parse({ tender_id: "00000000-0000-4000-8000-000000000001", bid_price: "27,500", cost: "" })).toMatchObject({ bid_price: 27500, cost: null });
    expect(importSchema.safeParse({ rows: [] }).success).toBe(false);
    expect(importSchema.safeParse({ rows: Array.from({ length: 501 }, () => ({ reference: "x" })) }).success).toBe(false);
  });

  it("file names are made safe for storage", () => {
    expect(safeFileName("../../etc/passwd")).toBe("passwd");
    expect(safeFileName("C:\\Users\\x\\Tender spec (v2).PDF")).toBe("Tender_spec_v2.PDF");
    expect(safeFileName("...hidden")).toBe("hidden");
    expect(safeFileName("a".repeat(300) + ".pdf")).toHaveLength(114);
  });
});

describe("Prompt 24C — deadlines, alerts and the inbox", () => {
  it("deadline states in Malta time", () => {
    expect(deadlineState(null, NOW)).toBe("none");
    expect(deadlineState(new Date(NOW - H).toISOString(), NOW)).toBe("past");
    expect(deadlineState("2027-03-01T20:00:00Z", NOW)).toBe("today");
    expect(deadlineState("2027-03-03T10:00:00Z", NOW)).toBe("soon");
    expect(deadlineState("2027-03-07T10:00:00Z", NOW)).toBe("week");
    expect(deadlineState("2027-03-20T10:00:00Z", NOW)).toBe("later");
    expect(relativeDays("2027-03-02T08:00:00Z", NOW)).toBe("tomorrow");
    expect(relativeDays("2027-03-05T08:00:00Z", NOW)).toBe("in 4 days");
    expect(nextDeadline({ clarification_deadline: "2027-03-02T10:00:00Z", submission_deadline: "2027-03-10T10:00:00Z" }, NOW)).toEqual({ kind: "clarification", at: "2027-03-02T10:00:00Z" });
    expect(nextDeadline({ clarification_deadline: "2027-02-20T10:00:00Z", submission_deadline: "2027-03-10T10:00:00Z" }, NOW)?.kind).toBe("submission");
  });

  it("needs attention: due soon with open tasks, undecided a week out, cancelled while live", () => {
    const soon = "2027-03-03T10:00:00Z";
    expect(tenderAttention(tender({ status: "accepted", submission_deadline: soon }), 2, NOW)).toBe("due-soon");
    expect(tenderAttention(tender({ status: "accepted", submission_deadline: soon }), 0, NOW)).toBeNull();
    expect(tenderAttention(tender({ status: "new", submission_deadline: "2027-03-07T10:00:00Z" }), 0, NOW)).toBe("decide");
    expect(tenderAttention(tender({ status: "new", submission_deadline: "2027-03-30T10:00:00Z" }), 0, NOW)).toBeNull();
    expect(tenderAttention(tender({ status: "watch", cancelled_at: "2027-02-28T10:00:00Z" }), 0, NOW)).toBe("cancelled");
    expect(tenderAttention(tender({ status: "rejected", cancelled_at: "2027-02-28T10:00:00Z" }), 0, NOW)).toBeNull();
    expect(ATTENTION_KINDS.map((k) => k.key)).toEqual(expect.arrayContaining(["tender-deadline", "tender-cancelled"]));
    expect(ATTENTION_RULES["tender-deadline"]).toMatch(/3 days/);
    expect(WORK_TYPE_LABEL.tender).toBe("Tender");
  });

  it("inbox filters and order", () => {
    expect(parseInboxFilters({ view: "decide", status: "bogus", category: "Fire alarm", q: "  ct  ", mine: "1" })).toEqual({ view: "decide", status: undefined, category: undefined, q: "ct", mine: true });
    const list = [
      tender({ id: "a", number: 1, status: "new", submission_deadline: "2027-03-20T10:00:00Z", title: "Lifts at Żebbuġ" }),
      tender({ id: "b", number: 2, status: "accepted", submission_deadline: "2027-03-05T10:00:00Z", owner_id: "me" }),
      tender({ id: "c", number: 3, status: "lost" }),
      tender({ id: "d", number: 4, status: "watch", category_id: "cctv" }),
    ];
    const ids = (f: Parameters<typeof applyInboxFilters>[1]) => applyInboxFilters(list, f, "me", { a: ["me"] }).sort(byDeadline).map((t) => t.id);
    expect(ids({})).toEqual(["b", "a", "d"]); // open, soonest first, no deadline last
    expect(ids({ view: "decide" })).toEqual(["a", "d"]);
    expect(ids({ view: "live" })).toEqual(["b"]);
    expect(ids({ view: "closed" })).toEqual(["c"]);
    expect(ids({ mine: true })).toEqual(["b", "a"]);
    expect(ids({ q: "zebbug" })).toEqual(["a"]);
    expect(ids({ q: "TND-4" })).toEqual(["d"]);
    expect(ids({ category: "cctv" })).toEqual(["d"]);
    expect(tenderRef(12)).toBe("TND-12");
  });
});

describe("Prompt 24C — the migration", () => {
  it("one table of tenders, de-duplicated by source + reference, with the statuses asked for", () => {
    expect(MIG).toContain("create unique index tenders_source_ref_key on public.tenders (source, ref_key);");
    expect(MIG).toContain("status in ('new', 'watch', 'accepted', 'rejected', 'submitted', 'won', 'lost')");
    expect(MIG).toContain("constraint tenders_reject_reason check (status <> 'rejected' or reject_reason is not null)");
    expect(MIG).toMatch(/published_estimate\s+numeric\(14, 2\)/);
    expect(MIG).toContain("opportunity_id         uuid unique references public.crm_opportunities (id)");
    // Status only through the buttons.
    expect(MIG).toContain("Use Accept, Reject, Watch, Submitted, Won or Lost to change its status");
  });

  it("every new table has row level security; files have no read policy; pricing needs pricing grants", () => {
    const tables = [...MIG.matchAll(/^create table public\.(\w+)/gm)].map((m) => m[1]);
    expect(tables.length).toBe(12);
    for (const t of tables) expect(MIG, t).toContain(`alter table public.${t} enable row level security;`);
    expect(MIG).not.toMatch(/on storage\.objects for select/);
    expect(MIG).toContain("values ('tenders', 'tenders', false,");
    expect(MIG).toContain(`create policy "tender pricing: pricing.view" on public.tender_pricing for select to authenticated using (app.tender_can(tender_id, 'pricing.view'));`);
    // Tender-only people: assigned, inside their pre-approved scope.
    expect(MIG).toContain("select exists (select 1 from public.tender_people tp where tp.user_id = p_user and tp.tender_id = app.try_uuid(p_tender))");
    expect(MIG).toContain("else app.grant_covers(p.id, 'tender.view', app.tender_ctx(p_tender)) end");
    expect(MIG).toMatch(/tender people: add inside the approved scope[\s\S]*?app\.tender_assignable\(user_id, tender_id\)/);
    // Notifications: tender types reach tender-only people too.
    expect(MIG).toContain("p_type not like 'access%' and p_type not like 'tender%'");
  });

  it("accept is locked (one opportunity, six tasks); reject needs a reason; the feed and daily run are server-only", () => {
    const accept = MIG.slice(MIG.indexOf("create or replace function public.tender_accept"), MIG.indexOf("create or replace function public.tender_reject"));
    expect(accept).toContain("where id = p_tender for update;");
    expect(accept).toContain("It was already accepted");
    expect((accept.match(/\(t\.id, '(documents|clarifications|site_visit|pricing|approval|submission)'/g) ?? []).length).toBe(6);
    expect(MIG).toContain("create unique index tender_tasks_one_of_each on public.tender_tasks (tender_id, kind) where kind <> 'other';");
    expect(MIG).toContain("raise exception 'Choose why it''s rejected'");
    expect(MIG).toContain("revoke all on function public.tender_import_token(text, jsonb) from public, anon, authenticated;");
    expect(MIG).toContain("grant execute on function public.tender_import_token(text, jsonb), public.tender_deadline_run() to service_role;");
    // Downloads are audited.
    expect(MIG).toMatch(/tender_file_download[\s\S]*?perform app\.audit\('downloaded', 'tender file'/);
    // Search finds tenders (no pricing), after loading pg_trgm (the SQL Editor isn't a superuser).
    expect(MIG.indexOf("select extensions.similarity('', '');")).toBeLessThan(MIG.indexOf("create or replace function public.search_all("));
    expect(MIG).toMatch(/select 'tender', t\.id::text/);
    expect(MIG.slice(MIG.indexOf("create or replace function public.search_all("), MIG.indexOf("grant execute on function public.search_all"))).not.toMatch(/tender_pricing|bid_price/);
  });

  it("the rollback refuses while tender data exists and restores what 0077 left", () => {
    expect(RB).toContain("Tender data would be lost");
    expect(RB).toContain("select extensions.similarity('', '');");
    expect(RB).toContain("p_type not like 'access%' then"); // 0075's notify
    expect(RB).toContain("raise exception 'A tender is chosen by its id'"); // 0077's scope check
    expect(RB).toMatch(/create or replace function app\.tender_assigned[\s\S]*?select false/);
    for (const t of ["tenders", "tender_people", "tender_pricing", "tender_files", "tender_import_tokens"]) expect(RB).toContain(`drop table public.${t};`);
  });
});

describe("Prompt 24C — the app", () => {
  it("file downloads: checked and audited by the database first, then a one-minute link; no caching", () => {
    const r = src("src/app/api/tenders/files/[id]/route.ts");
    expect(r.indexOf('supabase.rpc("tender_file_download"')).toBeGreaterThan(0);
    expect(r.indexOf('supabase.rpc("tender_file_download"')).toBeLessThan(r.indexOf("createAdminClient()"));
    expect(r).toContain("createSignedUrl(file.storage_path, 60");
    expect(r).toContain("no-store");
  });

  it("the feed endpoint: Bearer token, hashed, only the one database function, size limits", () => {
    const r = src("src/app/api/tenders/import/route.ts");
    expect(r).toContain('createHash("sha256")');
    expect(r).toContain('rpc("tender_import_token"');
    expect(r).not.toMatch(/\.from\(/); // reads no table
    expect(r).toContain("MAX_BYTES");
    expect(src("src/lib/supabase/proxy.ts")).toContain('"/api/tenders/import", // the write-only tender feed');
    const a = src("src/app/(app)/tenders/actions.ts");
    expect(a).toMatch(/export async function createImportToken[\s\S]*?await requireRole\("admin"\)/);
    expect(a).toMatch(/token_hash: hash/);
  });

  it("tender and pricing pages are never saved offline, without wiping staff's other pages", () => {
    const sw = src("public/sw.js");
    expect(sw).toContain(`const SKIP_OFFLINE = 'name="orion-offline" content="skip"';`);
    expect(sw).toMatch(/if \(html\.includes\(SKIP_OFFLINE\)[^\n]*\) return \(await caches\.open\(PAGES\)\)\.delete\(pageKey\(url\)\);/);
    expect(sw).toContain("const SKIP_PATHS = /^\\/(tenders|crm|q)(\\/|$)/;");
    for (const p of ["src/app/(app)/tenders/page.tsx", "src/app/(app)/tenders/[id]/page.tsx", "src/app/(app)/tenders/import/page.tsx", "src/app/(app)/crm/page.tsx", "src/app/(app)/crm/opportunities/[id]/page.tsx"]) {
      expect(src(p), p).toContain("<meta name={SKIP_OFFLINE_META.name} content={SKIP_OFFLINE_META.content} />");
    }
  });

  it("before database update 0078 the Tenders page is unchanged", () => {
    const page = src("src/app/(app)/tenders/page.tsx");
    expect(page).toContain("if (!(await tendersReady())) return <TendersPlaceholder />;");
    expect(src("src/lib/data/tenders.ts")).toContain('supabase.from("tenders").select("id").limit(1)');
    expect(src("src/app/api/cron/daily/route.ts")).toContain('admin.rpc("tender_deadline_run")');
  });

  it("search, notifications, audit, help and what's new", () => {
    expect(SEARCH_GROUPS.find((g) => g.key === "tenders")?.kinds).toEqual(["tender"]);
    expect(KIND_LABEL.tender).toBe("Tender");
    expect(categoryOf("tender_deadline")).toBe("tenders");
    expect(CATEGORIES.some((c) => c.key === "tenders")).toBe(true);
    for (const e of ["tender", "tender person", "tender file", "tender pricing", "tender import"]) expect(AUDIT_ENTITIES.some((x) => x.value === e), e).toBe(true);
    expect(describeAudit({ action: "downloaded", entity: "tender file", title: "spec.pdf · TND-3", changes: {} })).toBe("downloaded “spec.pdf · TND-3”");
    expect(WHATS_NEW.findIndex((w) => w.id === "2027-01-05-tender-inbox")).toBeLessThan(6);
    expect(WHATS_NEW.find((w) => w.id === "2027-01-05-tender-inbox")).toMatchObject({ help: "/help#tenders" });
    expect(HELP_TOPICS.find((t) => t.id === "tenders")?.guides.map((g) => g.title).slice(0, 5)).toEqual(["Bring tenders in", "Who gets it", "Decide: Accept, Reject or Watch", "Deadlines and reminders", "Files, contacts, notes and pricing"]);
    expect(HELP_TOPICS.find((t) => t.id === "tender-account")?.guides.some((g) => g.title === "Working on a tender")).toBe(true);
  });
});
