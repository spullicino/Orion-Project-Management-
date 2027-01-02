import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { AUDIT_ENTITIES, describeAudit } from "@/lib/audit";
import { HELP_TOPICS } from "@/lib/help";
import { categoryOf, MENTION_TYPES } from "@/lib/notify-model";
import {
  checklistProgress,
  CLARIFICATION_LABEL,
  clarificationDue,
  EXPORT_HEAD,
  EXPORT_PRICING_HEAD,
  exportCells,
  exportTime,
  isClosedStatus,
  OUTCOME_REASONS,
  submittedLate,
  TENDER_STATUS_LABEL,
  tendersCsv,
  type ExportTender,
} from "@/lib/tenders";
import {
  clarificationSchema,
  exportQuerySchema,
  messageFileSchema,
  messageSchema,
  outcomeSchema,
  submitSchema,
  templateSchema,
  tenderConvertSchema,
} from "@/lib/validation/tenders";
import { WHATS_NEW } from "@/lib/whats-new";

const src = (p: string) => readFileSync(p, "utf8");
const MIG = src("supabase/migrations/20270129000079_tender_workflow.sql");
const RB = src("supabase/rollbacks/20270129000079_tender_workflow.sql");
const T = "11111111-1111-4111-8111-111111111111";
const M = "22222222-2222-4222-8222-222222222222";
const NOW = Date.parse("2027-03-01T10:00:00Z");

const tender = (over: Partial<ExportTender> = {}): ExportTender =>
  ({
    id: T,
    number: 12,
    source: "epps",
    reference: "CT 2027/001",
    authority: "Ministry for Health",
    customer_id: null,
    project_id: null,
    title: "CCTV, Mater Dei",
    category_id: "cctv",
    published_estimate: 30000,
    published_on: "2027-02-01",
    clarification_deadline: "2027-03-05T11:00:00Z",
    submission_deadline: "2027-03-20T11:00:00Z",
    url: null,
    documents: [],
    fit_score: 80,
    fit_reason: null,
    status: "submitted",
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
    created_at: "2027-02-01T09:00:00Z",
    updated_at: "2027-02-01T09:00:00Z",
    category: "CCTV",
    owner: "Mark Borg",
    ...over,
  }) as ExportTender;

describe("24D model", () => {
  it("No bid is a closed status with its own reasons", () => {
    expect(TENDER_STATUS_LABEL.no_bid).toBe("No bid");
    expect(isClosedStatus("no_bid") && isClosedStatus("won") && isClosedStatus("lost") && isClosedStatus("rejected")).toBe(true);
    expect(isClosedStatus("accepted")).toBe(false);
    // The reasons match the database check exactly.
    const check = [...(MIG.match(/when 'won'\s+then reason in[\s\S]*?end\)/)?.[0] ?? "").matchAll(/reason in \(([^)]*)\)/g)].map((m) => m[1]);
    expect(check).toHaveLength(3);
    (["won", "lost", "no_bid"] as const).forEach((o, i) => expect(OUTCOME_REASONS[o].map((r) => `'${r.value}'`).join(", "), o).toBe(check[i]));
  });

  it("clarifications: due only while not asked, late or within two days", () => {
    expect(clarificationDue({ status: "draft", deadline: "2027-02-28T10:00:00Z" }, NOW)).toBe("late");
    expect(clarificationDue({ status: "draft", deadline: "2027-03-02T10:00:00Z" }, NOW)).toBe("soon");
    expect(clarificationDue({ status: "draft", deadline: "2027-03-10T10:00:00Z" }, NOW)).toBeNull();
    expect(clarificationDue({ status: "asked", deadline: "2027-02-28T10:00:00Z" }, NOW)).toBeNull();
    expect(clarificationDue({ status: "draft", deadline: null }, NOW)).toBeNull();
    expect(CLARIFICATION_LABEL.draft).toBe("To ask");
  });

  it("checklist progress: ready when every required item is ticked", () => {
    const p = checklistProgress([
      { required: true, done_at: "x" },
      { required: true, done_at: null },
      { required: false, done_at: null },
    ]);
    expect(p).toEqual({ total: 3, done: 1, required: 2, requiredDone: 1, ready: false });
    expect(checklistProgress([{ required: false, done_at: null }]).ready).toBe(true);
    expect(submittedLate("2027-03-20T11:01:00Z", "2027-03-20T11:00:00Z")).toBe(true);
    expect(submittedLate("2027-03-20T10:00:00Z", "2027-03-20T11:00:00Z")).toBe(false);
  });

  it("exports: pricing columns only when asked, Malta times, no formulas", () => {
    const rows = [
      tender({ pricing: { bid_price: 27500, cost: 21000, margin: 6500 }, submission: { submitted_at: "2027-03-19T15:30:00Z", receipt_reference: "RCPT-9" } }),
      tender({ id: M, number: 13, title: "=HYPERLINK(\"x\")", status: "no_bid", outcome: { outcome: "no_bid", reason: "no_capacity", competitor: null, winning_price: null } }),
    ];
    const plain = tendersCsv(rows, false);
    expect(plain.startsWith("\uFEFF")).toBe(true);
    const lines = plain.trim().split("\r\n");
    expect(lines[0]).toBe(EXPORT_HEAD.join(",")); // trim() drops the BOM
    expect(plain).not.toMatch(/27500|21000|Our bid/);
    expect(plain).toContain("'=HYPERLINK"); // never a formula in Excel
    expect(plain).toContain("2027-03-19 16:30"); // Malta time
    expect(plain).toContain("No capacity");
    const priced = tendersCsv(rows, true);
    expect(priced.split("\r\n")[0]).toBe("\uFEFF" + [...EXPORT_HEAD, ...EXPORT_PRICING_HEAD].join(","));
    expect(priced).toContain("27500,21000,6500");
    expect(exportCells(rows[1], true).slice(-3)).toEqual(["", "", ""]);
    expect(exportTime(null)).toBe("");
  });
});

describe("24D validation", () => {
  it("messages and their attachments", () => {
    expect(messageSchema.parse({ tender_id: T, body: " Hi " })).toEqual({ tender_id: T, body: "Hi", visibility: "internal", mentions: [] });
    expect(messageSchema.safeParse({ tender_id: T, body: "  " }).success).toBe(false);
    expect(messageSchema.safeParse({ tender_id: T, body: "x", visibility: "public" }).success).toBe(false);
    expect(messageFileSchema.safeParse({ tender_id: T, message_id: M, storage_path: `${T}/m/${M}/abc-quote.pdf`, file_name: "quote.pdf", size_bytes: 10 }).success).toBe(true);
    // Only under the message's own folder.
    expect(messageFileSchema.safeParse({ tender_id: T, message_id: M, storage_path: `${T}/abc-quote.pdf`, file_name: "q", size_bytes: 10 }).success).toBe(false);
    expect(messageFileSchema.safeParse({ tender_id: T, message_id: M, storage_path: `${T}/m/${M}/../x`, file_name: "q", size_bytes: 10 }).success).toBe(false);
  });

  it("clarifications, submission, outcome, convert, templates and exports", () => {
    expect(clarificationSchema.safeParse({ tender_id: T, question: "Is BMS in scope?", status: "answered" }).success).toBe(false);
    expect(clarificationSchema.safeParse({ tender_id: T, question: "Is BMS in scope?", status: "answered", answer: "No" }).success).toBe(true);
    expect(submitSchema.safeParse({ tender_id: T, reference: "", at: "2027-03-19T16:30" }).success).toBe(false);
    expect(submitSchema.safeParse({ tender_id: T, reference: "RCPT-9", at: "2027-03-19T16:30" }).success).toBe(true);
    expect(outcomeSchema.safeParse({ tender_id: T, outcome: "no_bid", reason: "price" }).success).toBe(false);
    expect(outcomeSchema.safeParse({ tender_id: T, outcome: "lost", reason: "lost_to_competitor", competitor: "Acme Ltd", winning_price: "25,000" }).success).toBe(true);
    expect(tenderConvertSchema.safeParse({ tender_id: T, maintenance: { every_unit: "months", every_count: "" } }).success).toBe(false);
    expect(tenderConvertSchema.safeParse({ tender_id: T, maintenance: { every_unit: "months", every_count: "6" } }).success).toBe(true);
    expect(templateSchema.safeParse({ name: "X", items: [] }).success).toBe(false);
    expect(exportQuerySchema.safeParse({ format: "xlsx" }).success).toBe(false);
    expect(exportQuerySchema.safeParse({ format: "pdf", id: T }).success).toBe(true);
  });
});

describe("24D database update 0079", () => {
  it("RLS on every new table, and external partners never get internal work", () => {
    for (const t of ["tender_messages", "tender_clarifications", "tender_checklist_templates", "tender_checklist_template_items", "tender_checklist_items", "tender_submissions", "tender_outcomes"]) {
      expect(MIG, t).toContain(`alter table public.${t} enable row level security;`);
    }
    expect(MIG).toMatch(/tender checklist: internal" on public.tender_checklist_items for select to authenticated using \(app.tender_internal/);
    expect(MIG).toMatch(/tender submissions: internal" on public.tender_submissions for select to authenticated using \(app.tender_internal/);
    expect(MIG).toMatch(/tender outcomes: internal" on public.tender_outcomes for select to authenticated using \(app.tender_internal/);
    expect(MIG).toMatch(/tender files: who may see it" on public.tender_files for select to authenticated\s+using \(app.tender_sees\(tender_id, visibility\)\)/);
    // History for partners: only what's theirs.
    expect(MIG).toMatch(/tender events: who may see it"[\s\S]{0,200}app.tender_internal\(tender_id\) or app.tender_event_shared\(kind, detail\)/);
    const shared = MIG.match(/create or replace function app.tender_event_shared[\s\S]*?\$\$;/)?.[0] ?? "";
    for (const k of ["checklist", "signed_off", "submitted", "outcome", "converted", "exported", "file_added", "file_downloaded", "accepted"]) expect(shared, k).not.toContain(`'${k}'`);
    // Storage still has no read policy: downloads only through the audited route.
    expect(MIG).not.toMatch(/on storage.objects for select/);
  });

  it("the known 24C issues", () => {
    // Accept no longer sets the opportunity's next action (it doubled the Download task in My Work)…
    const accept = MIG.match(/create or replace function public.tender_accept[\s\S]*?\$\$;/)?.[0] ?? "";
    expect(accept).not.toMatch(/next_action/);
    // …and the ones already made are cleared.
    expect(MIG).toMatch(/set next_action = null, next_action_at = null[\s\S]{0,300}'Download the tender documents'/);
    // Search: partial tender numbers and references.
    expect(MIG).toMatch(/t.number::text like tnd::text \|\| '%'/);
    expect(MIG).toContain("char_length(rk) >= 3");
    // The feed says "not set up" (503) rather than crashing.
    expect(src("src/app/api/tenders/import/route.ts")).toMatch(/503/);
  });

  it("the rollback refuses to lose data and undoes everything", () => {
    expect(RB).toMatch(/raise exception/);
    for (const t of ["tender_messages", "tender_clarifications", "tender_checklist_items", "tender_submissions", "tender_outcomes", "tender_checklist_templates", "tender_checklist_template_items"]) {
      expect(RB, t).toContain(`drop table public.${t}`);
    }
    expect(RB).toContain('create policy "tender events: who sees the tender"');
    expect(RB).toContain("drop function app.tender_event_shared(text, jsonb);");
  });
});

describe("24D app", () => {
  it("the export route asks the database, audits first and never caches", () => {
    const r = src("src/app/api/tenders/export/route.ts");
    expect(r).toMatch(/rpc\("tender_export_log"/);
    expect(r.indexOf('rpc("tender_export_log"')).toBeLessThan(r.indexOf('from("tender_pricing")'));
    expect(r).toMatch(/no-store/);
    expect(r).toMatch(/ok.get\(t.id\)!.pricing \? /);
    expect(r).toMatch(/ok.get\(t.id\)!.internal \? /);
  });

  it("server actions check the session first and validate", () => {
    const a = src("src/app/(app)/tenders/workflow-actions.ts");
    expect(a.startsWith('"use server"')).toBe(true);
    const fns = a.split("export async function ").slice(1);
    expect(fns.length).toBeGreaterThan(15);
    for (const fn of fns) expect(fn.match(/await (\w+)\(/)?.[1], fn.slice(0, 30)).toMatch(/^require(Account|ActiveProfile|Role)$/);
    expect(a).toMatch(/saveTemplate[\s\S]{0,80}requireRole\("admin"\)/);
  });

  it("the tender page keeps working before 0079 and hides internal work from partners", () => {
    const page = src("src/app/(app)/tenders/[id]/page.tsx");
    expect(page).toMatch(/workflowReady\(\)/);
    const sections = src("src/components/tenders/tender-sections.tsx");
    expect(sections).toMatch(/wp \? <Messages \{\.\.\.wp\} \/> : <Notes/);
    expect(sections).toMatch(/wp && internal && <Submission/);
    const view = src("src/components/tenders/tender-view.tsx");
    expect(view).toMatch(/rights.submit && staff && !wf/); // "Mark submitted" only before 0079
    const wf = src("src/components/tenders/tender-workflow.tsx");
    // Tap targets: every checkbox sits in a 44px label.
    expect(wf.match(/className="flex size-11 shrink-0 cursor-pointer items-center justify-center"/g)?.length).toBeGreaterThan(0);
    expect(wf).toMatch(/internal && <VisibilityPicker/);
  });

  it("notifications, audit, help and what's new", () => {
    expect(categoryOf("tender_mention")).toBe("tenders");
    expect(MENTION_TYPES).toContain("tender_mention");
    for (const e of ["tender message", "tender clarification", "tender submission", "tender outcome", "tender export"]) expect(AUDIT_ENTITIES.some((x) => x.value === e), e).toBe(true);
    expect(describeAudit({ action: "exported", entity: "tender export", title: "3 tenders · CSV", changes: { with_pricing: true } })).toBe("exported 3 tenders · CSV with pricing");
    expect(describeAudit({ action: "shared", entity: "tender file", title: "spec.pdf · TND-3", changes: {} })).toBe("shared “spec.pdf · TND-3” with the partners on the tender");
    expect(WHATS_NEW.findIndex((w) => w.id === "2027-01-06-tender-workflow")).toBeLessThan(3);
    expect(WHATS_NEW.find((w) => w.id === "2027-01-06-tender-workflow")).toMatchObject({ help: "/help#tenders" });
    const guides = HELP_TOPICS.find((t) => t.id === "tenders")?.guides.map((g) => g.title) ?? [];
    for (const g of ["Messages: internal or shared with partners", "Clarifications", "Submission checklist, sign-off and receipt", "Outcome: Won, Lost or No bid", "Exports"]) expect(guides).toContain(g);
  });
});
