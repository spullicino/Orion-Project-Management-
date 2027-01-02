import { NextResponse, type NextRequest } from "next/server";
import { isStaff } from "@/lib/access/account";
import { getSessionState } from "@/lib/auth/session";
import { categoryLabel, loadInbox, tendersReady, workflowReady } from "@/lib/data/tenders";
import { createClient } from "@/lib/supabase/server";
import { applyInboxFilters, maltaDay, parseInboxFilters, TENDER_COLS, tendersCsv, type ExportTender, type Tender } from "@/lib/tenders";
import { tenderPdf, tendersListPdf, type TenderPdfDetail } from "@/lib/tenders-pdf";
import { exportQuerySchema } from "@/lib/validation/tenders";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store, private" };
const say = (msg: string, status: number) => new NextResponse(msg, { status, headers: { ...NO_STORE, "Content-Type": "text/plain; charset=utf-8" } });

/**
 * Tenders as CSV or PDF: one tender (?id=) or the inbox as filtered. The database decides what's in it
 * (tender_export_log): only tenders this person may see and export, pricing only with a pricing grant,
 * internal work (submission, outcome, checklist) never for external partners — and it writes the export to
 * the audit log before anything is sent. Never cached.
 */
export async function GET(req: NextRequest) {
  const state = await getSessionState();
  if (!state.userId || !state.profile || state.profile.status !== "active") return say("Sign in first", 401);
  const q = exportQuerySchema.safeParse(Object.fromEntries(req.nextUrl.searchParams.entries()));
  if (!q.success) return say("Choose CSV or PDF", 400);
  if (!(await tendersReady()) || !(await workflowReady())) return say("Run database update 0079 first", 409);
  const me = state.profile;
  const staff = isStaff(me);
  const supabase = await createClient();

  // What's on screen: one tender, or the inbox list with its filters.
  let shown: Tender[];
  if (q.data.id) {
    const { data } = await supabase.from("tenders").select(TENDER_COLS).eq("id", q.data.id).maybeSingle();
    if (!data) return say("Not found", 404);
    shown = [data as unknown as Tender];
  } else {
    const inbox = await loadInbox(supabase);
    shown = applyInboxFilters(inbox.tenders, parseInboxFilters(Object.fromEntries(req.nextUrl.searchParams.entries())), me.id, inbox.peopleOn);
  }
  if (!shown.length) return say("No tenders to export", 404);

  const { data: allowed, error } = await supabase.rpc("tender_export_log", { p_ids: shown.map((t) => t.id).slice(0, 2000), p_format: q.data.format, p_what: q.data.id ? "tender" : "list" });
  if (error) return say(/can't export/i.test(error.message) ? "You don't have an export grant for these tenders" : "The export failed", /can't export/i.test(error.message) ? 403 : 500);
  const ok = new Map((allowed ?? []).map((a) => [a.id, a]));
  const rows = shown.filter((t) => ok.has(t.id));
  const pricingIds = rows.filter((t) => ok.get(t.id)!.pricing).map((t) => t.id);
  const internalIds = rows.filter((t) => ok.get(t.id)!.internal).map((t) => t.id);
  const withPricing = pricingIds.length > 0;

  const [cats, pricing, subs, outs, profiles] = await Promise.all([
    supabase.rpc("tender_categories"),
    withPricing ? supabase.from("tender_pricing").select("tender_id, bid_price, cost, margin").in("tender_id", pricingIds) : Promise.resolve({ data: [] }),
    internalIds.length ? supabase.from("tender_submissions").select("tender_id, submitted_at, receipt_reference").in("tender_id", internalIds) : Promise.resolve({ data: [] }),
    internalIds.length ? supabase.from("tender_outcomes").select("tender_id, outcome, reason, competitor, winning_price, lessons").in("tender_id", internalIds) : Promise.resolve({ data: [] }),
    staff ? supabase.from("profiles").select("id, first_name, last_name, email").in("id", [...new Set(rows.map((t) => t.owner_id).filter(Boolean) as string[])]) : Promise.resolve({ data: [] }),
  ]);
  const catNames = Object.fromEntries(((cats.data ?? []) as { id: string; name: string }[]).map((c) => [c.id, c.name]));
  const byId = <T extends { tender_id: string }>(list: T[] | null | undefined) => new Map((list ?? []).map((r) => [r.tender_id, r]));
  const p = byId(pricing.data as { tender_id: string; bid_price: number | null; cost: number | null; margin: number | null }[]);
  const s = byId(subs.data as { tender_id: string; submitted_at: string | null; receipt_reference: string | null }[]);
  const o = byId(outs.data as { tender_id: string; outcome: string; reason: string; competitor: string | null; winning_price: number | null; lessons: string | null }[]);
  const names = Object.fromEntries(((profiles.data ?? []) as { id: string; first_name: string | null; last_name: string | null; email: string }[]).map((x) => [x.id, `${x.first_name ?? ""} ${x.last_name ?? ""}`.trim() || x.email]));
  const list: ExportTender[] = rows.map((t) => ({
    ...t,
    category: categoryLabel(t.category_id, catNames),
    owner: t.owner_id ? (names[t.owner_id] ?? null) : null,
    // Pricing only where the database said so; internal work only for Orion-internal people.
    pricing: ok.get(t.id)!.pricing ? (p.get(t.id) ?? null) : null,
    submission: ok.get(t.id)!.internal ? (s.get(t.id) ?? null) : null,
    outcome: ok.get(t.id)!.internal ? (o.get(t.id) ?? null) : null,
  }));
  const who = `${me.first_name ?? ""} ${me.last_name ?? ""}`.trim() || "Orion";
  const day = maltaDay(Date.now());

  if (q.data.format === "csv") {
    const name = q.data.id && list[0] ? `tender-${list[0].number}-${day}.csv` : `tenders-${day}.csv`;
    return new NextResponse(tendersCsv(list, withPricing), {
      headers: { ...NO_STORE, "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"` },
    });
  }
  let pdf: ArrayBuffer;
  if (q.data.id && list[0]) {
    const t = list[0];
    const internal = ok.get(t.id)!.internal;
    const [clar, check] = await Promise.all([
      supabase.from("tender_clarifications").select("number, question, answer, status, deadline").eq("tender_id", t.id).order("number"),
      internal ? supabase.from("tender_checklist_items").select("title, required, done_at").eq("tender_id", t.id).order("position") : Promise.resolve({ data: null }),
    ]);
    const detail: TenderPdfDetail = {
      clarifications: (clar.data ?? []) as TenderPdfDetail["clarifications"],
      checklist: (check.data as TenderPdfDetail["checklist"]) ?? null,
      lessons: internal ? (o.get(t.id)?.lessons ?? null) : null,
    };
    pdf = await tenderPdf(t, !!t.pricing, detail, who);
  } else {
    pdf = await tendersListPdf(list, withPricing, who);
  }
  const name = q.data.id && list[0] ? `tender-${list[0].number}-${day}.pdf` : `tenders-${day}.pdf`;
  return new NextResponse(pdf, { headers: { ...NO_STORE, "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${name}"` } });
}
