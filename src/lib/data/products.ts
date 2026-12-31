import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { Product } from "@/types/materials";

/** The database hands out at most this many rows per request (Supabase's max_rows). */
const PAGE = 1000;
/** How many the request form carries (and the phone keeps for offline use); beyond this the search asks the server. */
export const PRODUCT_LIST_MAX = 5000;

/**
 * Active products for the request form, fetched a page at a time — one request used to stop at the
 * database's 1,000-row cap, which cut the A–Z list off part-way (e.g. in the middle of "Cable…").
 * Empty (not an error) before database update 0021.
 */
export async function getActiveProducts(): Promise<Product[]> {
  const supabase = await createClient();
  const all: Product[] = [];
  for (let from = 0; from < PRODUCT_LIST_MAX; from += PAGE) {
    const { data, error } = await supabase
      .from("products")
      .select("id, name, unit, category, code, active")
      .eq("active", true)
      .order("name")
      .order("id") // a fixed order, so pages don't overlap or skip
      .range(from, Math.min(from + PAGE, PRODUCT_LIST_MAX) - 1);
    if (error) return all;
    all.push(...((data ?? []) as Product[]));
    if (!data || data.length < PAGE) break;
  }
  return all;
}
