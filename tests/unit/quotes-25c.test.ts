import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { HELP_TOPICS } from "@/lib/help";
import { categoryOf } from "@/lib/notify-model";
import { answerCodeEmail, defaultSelection, deviceLabel, selectionProblem, selectionTotals, toggleOption } from "@/lib/quote-answer";
import { displayStatus } from "@/lib/quote-send";
import { answerConfirmSchema, answerStartSchema } from "@/lib/validation/quotes";
import { WHATS_NEW } from "@/lib/whats-new";

const src = (f: string) => readFileSync(f, "utf8");
const MIG = src("supabase/migrations/20270201000082_quote_responses.sql");
const RB = src("supabase/rollbacks/20270201000082_quote_responses.sql");
const M81 = src("supabase/migrations/20270131000081_quotes_sending.sql");
const fn = (sql: string, name: string) => {
  const i = sql.indexOf(`function ${name}(`);
  return sql.slice(i, sql.indexOf("\n$$;", i));
};

const opt = (label: string, kind: "base" | "alternative" | "optional", excl: number, vat: number) => ({ label, kind, sell_excl: excl, vat_total: vat, sell_incl: excl + vat, vat: [], sections: [] });
const OPTIONS = [opt("Base", "base", 17695, 2877.1), opt("Wireless", "alternative", 16000, 2880), opt("Extra storage", "optional", 2080, 374.4), opt("Maintenance", "optional", 900.55, 162.1)];
const TOKEN = "a".repeat(48);

describe("25C — choosing options and totals (the same sums the database keeps)", () => {
  it("starts at the base price; a main option replaces the other; add-ons toggle", () => {
    expect(defaultSelection(OPTIONS)).toEqual([0]);
    expect(defaultSelection([OPTIONS[2]])).toEqual([0]);
    expect(toggleOption(OPTIONS, [0], 1)).toEqual([1]);
    expect(toggleOption(OPTIONS, [0, 2], 1)).toEqual([1, 2]);
    expect(toggleOption(OPTIONS, [0], 3)).toEqual([0, 3]);
    expect(toggleOption(OPTIONS, [0, 3], 3)).toEqual([0]);
  });
  it("adds up to the cent", () => {
    expect(selectionTotals(OPTIONS, [0, 2])).toEqual({ sell_excl: 19775, vat_total: 3251.5, sell_incl: 23026.5 });
    expect(selectionTotals(OPTIONS, [1, 2, 3])).toEqual({ sell_excl: 18980.55, vat_total: 3416.5, sell_incl: 22397.05 });
    expect(selectionTotals(OPTIONS, [0, 0])).toEqual(selectionTotals(OPTIONS, [0]));
  });
  it("checks the choice like the database does", () => {
    expect(selectionProblem(OPTIONS, [0, 2], "accepted")).toBe("");
    expect(selectionProblem(OPTIONS, [2], "accepted")).toMatch(/base price or an alternative/);
    expect(selectionProblem(OPTIONS, [0, 1], "accepted")).toMatch(/one main option/);
    expect(selectionProblem(OPTIONS, [], "declined")).toBe("");
    // Same messages as app.quote_response_options.
    expect(fn(MIG, "app.quote_response_options")).toContain("Choose the base price or an alternative to accept");
    expect(fn(MIG, "app.quote_response_options")).toContain("Choose one main option (the base price or one alternative)");
  });
});

describe("25C — the code email and the forms", () => {
  it("has the code, the quote and nothing else: no link, no prices", () => {
    const m = answerCodeEmail({ ref: "QUO-1002", rev: "B", title: "CCTV <new wing>", code: "042917", kind: "accepted" });
    expect(m.subject).toBe("Your code: 042917 — quotation QUO-1002 rev B");
    expect(m.text).toContain("to accept quotation QUO-1002 rev B");
    expect(m.text).toContain("15 minutes");
    expect(`${m.text} ${m.html}`).not.toMatch(/https?:|\/q\/|€|<img/);
    expect(m.html).toContain("CCTV &lt;new wing&gt;");
    expect(answerCodeEmail({ ref: "QUO-1", rev: "A", title: "x", code: "1", kind: "changes_requested" }).text).toContain("ask for changes to");
  });
  it("validates what the client sends", () => {
    expect(answerStartSchema.safeParse({ token: TOKEN, kind: "accepted", options: [0, 2], name: "Jo Client", email: 0 }).success).toBe(true);
    expect(answerStartSchema.safeParse({ token: "nope", kind: "accepted", options: [0], name: "Jo Client", email: 0 }).success).toBe(false);
    expect(answerStartSchema.safeParse({ token: TOKEN, kind: "accepted", options: [0], name: "J", email: 0 }).success).toBe(false);
    expect(answerStartSchema.safeParse({ token: TOKEN, kind: "approved", options: [0], name: "Jo Client", email: 0 }).success).toBe(false);
    const changes = answerStartSchema.safeParse({ token: TOKEN, kind: "changes_requested", options: [], name: "Jo Client", email: 0, message: "" });
    expect(changes.success ? "" : changes.error.issues[0].message).toBe("Say what you'd like changed");
    expect(answerConfirmSchema.safeParse({ token: TOKEN, codeId: "00000000-0000-4000-8000-000000000001", code: "123456" }).success).toBe(true);
    expect(answerConfirmSchema.safeParse({ token: TOKEN, codeId: "00000000-0000-4000-8000-000000000001", code: "12345" }).success).toBe(false);
  });
  it("names the browser plainly for the record", () => {
    expect(deviceLabel("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1")).toBe("Safari on iPhone");
    expect(deviceLabel("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36")).toBe("Chrome on Windows");
    expect(deviceLabel(null)).toBe("Unknown browser");
  });
});

describe("25C — statuses", () => {
  const now = Date.parse("2027-01-10T10:00:00Z");
  it("shows the client's answer on a sent quote", () => {
    expect(displayStatus({ status: "sent", sentValidUntil: "2027-02-01", answer: "accepted" }, now)).toBe("accepted");
    expect(displayStatus({ status: "sent", sentValidUntil: "2027-01-01", answer: "declined" }, now)).toBe("declined");
    expect(displayStatus({ status: "sent", sentValidUntil: "2027-02-01", answer: "changes_requested" }, now)).toBe("changes_requested");
    // A new revision being approved takes over from "changes requested"; withdrawn always wins.
    expect(displayStatus({ status: "sent", revStatus: "pending_approval", answer: "changes_requested" }, now)).toBe("pending_approval");
    expect(displayStatus({ status: "withdrawn", answer: "accepted" }, now)).toBe("withdrawn");
    // Before 0082 there is no answer: as 25B.
    expect(displayStatus({ status: "sent", sentValidUntil: "2027-02-01" }, now)).toBe("sent");
  });
  it("notifications go to Quotes", () => {
    expect(categoryOf("quote_response")).toBe("quotes");
  });
});

describe("25C — database update 0082", () => {
  it("only the server (service role) makes and checks codes; nobody reads answers or codes directly", () => {
    for (const f of ["quote_response_start(text, text, integer[], text, integer, text, text, text)", "quote_response_confirm(text, uuid, text, text, text)", "quote_response_void(uuid)"]) {
      expect(MIG).toContain(`revoke all on function public.${f} from public, anon, authenticated;`);
      expect(MIG).toContain(`grant execute on function public.${f} to service_role;`);
    }
    expect(MIG).toContain("revoke all on public.quote_responses, public.quote_response_codes from public, anon, authenticated;");
    expect(MIG).toContain("alter table public.quote_responses enable row level security;");
    expect(MIG).toContain("alter table public.quote_response_codes enable row level security;");
    expect(MIG).not.toMatch(/grant (select|insert|update|delete|all)[^;]*quote_response(s|_codes)[^;]*to (anon|authenticated)/);
    // The link page stays anonymous-only-with-a-valid-token.
    expect(MIG).toContain("grant execute on function public.quote_link_open(text, boolean) to anon, authenticated;");
    expect(fn(MIG, "public.quote_link_open")).toContain("p_token !~ '^[0-9a-f]{48}$'");
    // Codes are stored hashed, expire, and wrong tries count (a result, not an error that would undo the count).
    expect(fn(MIG, "public.quote_response_start")).toContain("sha256(convert_to(v_id::text || ':' || v_code");
    expect(fn(MIG, "public.quote_response_start")).toContain("interval '15 minutes'");
    expect(fn(MIG, "public.quote_response_start")).toContain(">= 5 then");
    expect(fn(MIG, "public.quote_response_confirm")).toContain("attempts = attempts + 1");
  });
  it("never puts a cost, margin, supplier or internal file on the link or in the answer", () => {
    for (const f of ["public.quote_link_open", "public.quote_response_start", "public.quote_response_confirm", "app.quote_response_options"]) {
      expect(fn(MIG, f)).not.toMatch(/unit_cost|quote_line_costs|supplier|margin|cost_note/);
    }
    // Files on the link are only the ones the customer may see.
    expect(fn(MIG, "public.quote_link_open")).toContain("a.include_in_pack");
    // Staff: amounts only with pricing.view, the IP / browser only for editors.
    expect(fn(MIG, "public.quote_responses_for")).toContain("money := app.quote_can(p_quote, 'pricing.view')");
    expect(fn(MIG, "public.quote_responses_for")).toContain("evidence := app.quote_editable(p_quote) or app.is_admin()");
  });
  it("the answer is kept for good; notifications carry no amounts", () => {
    expect(MIG).toContain("create trigger quote_responses_locked before update or delete on public.quote_responses");
    expect(MIG).toContain("create unique index quote_responses_one_final on public.quote_responses (revision_id) where kind in ('accepted', 'declined');");
    const c = fn(MIG, "public.quote_response_confirm");
    const notify = c.slice(c.indexOf("-- Told:"), c.indexOf("return jsonb_build_object('ok', true"));
    expect(notify).not.toMatch(/sell_|v_excl|v_incl|v_vat|money/);
    // Won / lost stays a person's decision (24B needs a reason).
    const pipe = fn(MIG, "app.quote_pipeline_response");
    expect(pipe).toContain("if o.id is null or o.stage in ('won', 'lost') then return; end if;");
    expect(pipe).not.toMatch(/then 'won'|then 'lost'|stage = 'won'|stage = 'lost'|outcome_reason/);
  });
  it("0081's link function is kept as it was, so the rollback puts it back exactly; the rollback refuses once anyone answered", () => {
    const a = M81.indexOf("create or replace function public.quote_link_open");
    const b = M81.indexOf("grant execute on function public.quote_link_open", a);
    expect(RB).toContain(M81.slice(a, b));
    expect(RB.indexOf("begin;")).toBeLessThan(RB.indexOf("raise exception 'A client has already answered a quote"));
    expect(RB).toMatch(/commit;\s*$/);
    expect(RB).toContain("drop table if exists public.quote_responses;");
    expect(RB).toContain("alter table public.quotes drop column if exists client_response_at, drop column if exists client_response;");
  });
});

describe("25C — the app", () => {
  const actions = src("src/app/q/[token]/actions.ts");
  it("public actions: validate, rate-limit, then the server-only functions; nothing refreshes under the client", () => {
    for (const name of ["requestAnswerCode", "confirmAnswer"]) {
      const body = actions.slice(actions.indexOf(`export async function ${name}`));
      const parse = body.indexOf(".safeParse(");
      const limit = body.indexOf("rateLimit(");
      const admin = body.indexOf("createAdminClient()");
      expect(parse).toBeGreaterThan(0);
      expect(limit).toBeGreaterThan(parse);
      expect(admin).toBeGreaterThan(limit);
    }
    expect(actions).not.toMatch(/revalidatePath\(/);
    // The code never goes back to the browser.
    const start = actions.slice(actions.indexOf("export async function requestAnswerCode"), actions.indexOf("export type AnswerDone"));
    expect(start).toContain("return { ok: true, data: { codeId: s.code_id, masked: s.masked } };");
    expect(start).not.toMatch(/data: \{[^}]*code: s\.code/);
    // A failed email voids the code.
    expect(start).toContain('admin.rpc("quote_response_void"');
  });
  it("the page gives the answer panel only names, kinds and totals", () => {
    const page = src("src/app/q/[token]/page.tsx");
    expect(page).toContain("options={doc.options.map((o) => ({ label: o.label, kind: o.kind, sell_excl: o.sell_excl, vat_total: o.vat_total, sell_incl: o.sell_incl }))}");
    expect(page).toContain("if (q.withdrawn) return <Withdrawn");
    const panel = src("src/components/crm/quote-answer-panel.tsx");
    expect(panel).not.toMatch(/unit_cost|margin|supplier|quote_line_costs/i);
    expect(panel).toContain('autoComplete="one-time-code"');
    expect(panel).toContain('inputMode="numeric"');
  });
  it("never indexed or kept offline", () => {
    expect(src("next.config.ts")).toContain('source: "/q/:path*"');
    expect(src("next.config.ts")).toContain('{ key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" }');
    expect(src("public/sw.js")).toMatch(/SKIP_PATHS = \/\^\\\/\(tenders\|crm\|q\)/);
    expect(src("src/app/q/[token]/page.tsx")).toContain("robots: { index: false, follow: false, nocache: true }");
  });
  it("staff: the answer card, no new revision after acceptance, My Work / Inbox / Today", () => {
    expect(src("src/components/crm/quote-builder.tsx")).toContain('sending?.answer !== "accepted"');
    expect(src("src/components/crm/quote-builder.tsx")).toContain("answers={sending?.answers ?? null}");
    const work = src("src/lib/data/work.ts");
    expect(work).toContain('part("client answers"');
    expect(work.match(/await quoteAnswersToAct\(supabase/g)?.length).toBe(2);
    expect(src("src/lib/data/crm-hub.ts")).toContain("quoteAnswersToAct(supabase, me)");
    // Before 0082 the column isn't there: quietly nothing.
    expect(work).toContain('/client_response/.test(r.error.message) ? [] : need(r)');
    expect(src("src/lib/data/quotes.ts")).toContain("answers: answers.error ? null :");
  });
  it("help and What's new", () => {
    expect(WHATS_NEW.find((w) => w.id === "2027-01-10-quotes-answers")).toMatchObject({ id: "2027-01-10-quotes-answers", help: "/help#quotes", minRole: "manager" });
    const g = HELP_TOPICS.find((t) => t.id === "quotes")!.guides.find((x) => x.title === "When the client answers")!;
    expect(g.steps.join(" ")).toMatch(/6-digit code/);
    expect(g.steps.join(" ")).toMatch(/not a qualified electronic signature/);
  });
});
