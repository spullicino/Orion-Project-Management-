import { NextResponse, type NextRequest } from "next/server";
import { isStaff } from "@/lib/access/account";
import { getSessionState } from "@/lib/auth/session";
import { searchCatalogue, type CatalogueRow } from "@/lib/product-search";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/** The database hands out at most 1,000 rows per request. */
const PAGE = 1000;
const MAX = 20000;

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "cache-control": "no-store" } });

/**
 * GET /api/products/search?q=twin+cable — searches the whole product catalogue (not just the copy on
 * the phone) with the same word matching as the list: every word, any order, part of a word,
 * commas / & ignored. A plain GET rather than a server action, so a phone still running an older
 * version of the app can always use it (server actions change with every release).
 *
 * Answers with the active matches (best first), how many products there are, and any retired
 * products that match — so the list can say "retired" instead of showing nothing.
 */
export async function GET(request: NextRequest) {
  const q = (request.nextUrl.searchParams.get("q") ?? "").slice(0, 100);
  const state = await getSessionState().catch(() => null);
  if (!state?.userId) return json({ error: "Please sign in again." }, 401);
  if (state.profile?.status !== "active") return json({ error: "Your account isn't active." }, 403);
  if (!isStaff(state.profile)) return json({ error: "Not available for your account." }, 403);

  // Small catalogues come back in one request; the words are matched here, not by database filters.
  const supabase = await createClient();
  const rows: CatalogueRow[] = [];
  for (let from = 0; from < MAX; from += PAGE) {
    const { data, error } = await supabase.from("products").select("id, name, unit, category, code, active").order("name").order("id").range(from, from + PAGE - 1);
    if (error) return json({ error: /does not exist|schema cache/i.test(error.message) ? "Products need the latest database update." : "Couldn't read the product list." }, 500);
    rows.push(...((data ?? []) as CatalogueRow[]));
    if (!data || data.length < PAGE) break;
  }
  return json(searchCatalogue(rows, q));
}
