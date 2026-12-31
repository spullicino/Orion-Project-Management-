import { normalizeSearch, searchWords } from "@/lib/text-search";

type Findable = { id: string; name: string; category?: string | null; code?: string | null };

/**
 * Products that match every word typed (any order, part of a word), best first — not alphabetical,
 * so a long catalogue can't push the right product past the end of the list:
 *  1. each word starts a word of the name ("twin" → "Cable, Twin & Earth"),
 *  2. then it's inside a word of the name,
 *  3. then only in the category / code.
 * Ties: shorter names first (closer to what was typed), then A–Z.
 */
export function findProducts<T extends Findable>(products: T[], query: string, limit = 30): { shown: T[]; total: number } {
  const words = searchWords(query);
  if (!words.length) return { shown: products.slice(0, limit), total: products.length };
  const scored: { p: T; score: number; name: string }[] = [];
  for (const p of products) {
    const name = normalizeSearch(p.name);
    const nameWords = name.split(" ");
    const tightName = name.replace(/ /g, "");
    const rest = normalizeSearch(`${p.category ?? ""} ${p.code ?? ""}`);
    let score = 0;
    let ok = true;
    for (const w of words) {
      if (nameWords.some((n) => n.startsWith(w))) continue;
      if (name.includes(w) || tightName.includes(w)) score += 1;
      else if (rest.includes(w) || rest.replace(/ /g, "").includes(w)) score += 3;
      else {
        ok = false;
        break;
      }
    }
    if (ok) scored.push({ p, score, name });
  }
  scored.sort((a, b) => a.score - b.score || a.name.length - b.name.length || a.name.localeCompare(b.name, undefined, { numeric: true }));
  return { shown: scored.slice(0, limit).map((s) => s.p), total: scored.length };
}

/** Joins the phone's list with products found on the server (no duplicates; the phone's copy wins). */
export function mergeProducts<T extends { id: string }>(local: T[], found: T[]): T[] {
  if (!found.length) return local;
  const seen = new Set(local.map((p) => p.id));
  return [...local, ...found.filter((p) => !seen.has(p.id))];
}

export type CatalogueRow = { id: string; name: string; unit: string; category: string | null; code: string | null; active: boolean };
export type CatalogueAnswer = {
  /** Active matches, best first (at most 50). */
  products: CatalogueRow[];
  /** All active matches (may be more than listed). */
  total: number;
  /** How many active products there are in all. */
  catalogue: number;
  /** Retired products that match (at most 5) — so the list can say why they're missing. */
  retired: string[];
};

/** The search route's answer for a catalogue (active and retired rows) and what was typed. */
export function searchCatalogue(rows: CatalogueRow[], query: string): CatalogueAnswer {
  const active = rows.filter((r) => r.active);
  if (!searchWords(query).length) return { products: [], total: 0, catalogue: active.length, retired: [] };
  const found = findProducts(active, query, 50);
  return {
    products: found.shown,
    total: found.total,
    catalogue: active.length,
    retired: findProducts(rows.filter((r) => !r.active), query, 5).shown.map((r) => r.name),
  };
}
