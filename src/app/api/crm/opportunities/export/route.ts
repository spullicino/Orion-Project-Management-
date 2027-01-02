import { NextResponse, type NextRequest } from "next/server";
import { getCurrentProfile } from "@/lib/auth/session";
import { loadPipeline, pipelineReady } from "@/lib/data/opportunities";
import { getModuleLevel } from "@/lib/modules";
import { applyFilters, parseFilters, toCsv, type Pricing } from "@/lib/opportunities";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/**
 * CSV of the pipeline as filtered. The database decides what's in it: only opportunities this person may see
 * and export, pricing columns only where they have a pricing grant, and every download is in the audit log.
 */
export async function GET(req: NextRequest) {
  const profile = await getCurrentProfile();
  if (!profile || profile.status !== "active") return new NextResponse("Sign in first", { status: 401 });
  if (!(await getModuleLevel(profile, "crm"))) return new NextResponse("You don't have CRM access", { status: 403 });
  if (!(await pipelineReady())) return new NextResponse("Run database update 0077 first", { status: 409 });
  const supabase = await createClient();
  const data = await loadPipeline(supabase);
  const sp = Object.fromEntries(req.nextUrl.searchParams.entries());
  const shown = applyFilters(data.opportunities, parseFilters(sp), profile.id, data.customerNames);
  const withPricing = Object.keys(data.pricing).length > 0;
  const { data: allowed, error } = await supabase.rpc("crm_opportunity_export", { p_ids: shown.map((o) => o.id), p_pricing: withPricing });
  if (error) return new NextResponse(/don't have|not allowed|permission/i.test(error.message) ? "You don't have an export grant for opportunities" : error.message, { status: 403 });
  const ok = new Set(allowed ?? []);
  const names = Object.fromEntries(data.people.map((p) => [p.id, p.name]));
  const cats = Object.fromEntries(data.categories.map((c) => [c.id, c.name]));
  const teams = Object.fromEntries(data.teams.map((t) => [t.id, t.name]));
  const rows = shown
    .filter((o) => ok.has(o.id))
    .map((o) => ({
      ...o,
      customer: o.customer_id ? (data.customerNames[o.customer_id] ?? null) : null,
      owner: o.owner_id ? (names[o.owner_id] ?? null) : null,
      category: o.category_id ? (cats[o.category_id] ?? o.category_id) : null,
      team: o.team_id ? (teams[o.team_id] ?? null) : null,
    }));
  const pricing: Record<string, Pricing> | null = withPricing ? data.pricing : null;
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Malta" }).format(new Date());
  return new NextResponse(toCsv(rows, pricing), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="opportunities-${day}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
