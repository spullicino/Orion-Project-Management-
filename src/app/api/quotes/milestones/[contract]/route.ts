import { NextResponse, type NextRequest } from "next/server";
import { getCurrentProfile } from "@/lib/auth/session";
import { getModuleLevel } from "@/lib/modules";
import { milestonesCsv, type MilestoneRow } from "@/lib/quote-contract";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/**
 * CSV of a contract's payment milestones (0083), for whoever makes the invoices in the accounts system. The
 * database decides: people who may see prices and change the quote (or export quotes), and every download is
 * in the quote's history and the audit log. Nothing here makes an invoice.
 */
export async function GET(_req: NextRequest, ctx: { params: Promise<{ contract: string }> }) {
  const { contract } = await ctx.params;
  const profile = await getCurrentProfile();
  if (!profile || profile.status !== "active") return new NextResponse("Sign in first", { status: 401 });
  if (!(await getModuleLevel(profile, "crm"))) return new NextResponse("You don't have CRM access", { status: 403 });
  if (!/^[0-9a-f-]{36}$/i.test(contract)) return new NextResponse("Not found", { status: 404 });
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("quote_milestones_export", { p_contract: contract });
  if (error) {
    if (/Could not find the function|schema cache/i.test(error.message)) return new NextResponse("Run database update 0083 first", { status: 409 });
    return new NextResponse(/can't export/i.test(error.message) ? "You can't export this contract's milestones" : "Not found", { status: /can't export/i.test(error.message) ? 403 : 404 });
  }
  const rows = (data ?? []) as unknown as MilestoneRow[];
  const ref = (rows[0]?.quote ?? "contract").replace(/[^A-Za-z0-9-]/g, "");
  return new NextResponse(milestonesCsv(rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${ref}-milestones.csv"`,
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
