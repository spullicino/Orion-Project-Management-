/**
 * "Nothing matches" in the same words on every list (Prompt 15B): the search is echoed back, other
 * filters are named, and the count says the records are still there — e.g. "0 of 131 products".
 */
export type NoMatch = { title: string; description: string; clearLabel: "Clear search" | "Clear filters"; alsoClearAll: boolean };

export function noMatch({ noun, query, filters = [], total, list }: {
  /** Plural, lower case: "plans", "products". */
  noun: string;
  /** What's typed in the search box (trimmed here). */
  query?: string | null;
  /** The other filters that are on, as their chip labels ("Type: Service", "Urgent only"). */
  filters?: string[];
  /** How many there are without the search and filters (in this list). */
  total: number;
  /** The list or tab it's in ("Overdue"), when it matters. */
  list?: string | null;
}): NoMatch {
  const q = (query ?? "").trim();
  const title = q ? `No ${noun} match “${q}”` : `No ${noun} match these filters`;
  const where = list ? ` in “${list}”` : "";
  const also = q && filters.length ? ` Also filtered by ${filters.join(", ")}.` : !q && filters.length ? ` Filters on: ${filters.join(", ")}.` : "";
  const still = total > 0 ? `0 of ${total} ${total === 1 ? singular(noun) : noun}${where} — the rest are still there.` : `There are no ${noun}${where} yet.`;
  return { title, description: `${still}${also}`, clearLabel: q ? "Clear search" : "Clear filters", alsoClearAll: !!q && filters.length > 0 };
}

/** "0 of 131 products" / "12 products": the count line under a filtered list. */
export function countOf(shown: number, total: number, noun: string, filtering: boolean) {
  const n = (k: number) => (k === 1 ? singular(noun) : noun);
  return filtering && shown !== total ? `${shown} of ${total} ${n(total)}` : `${shown} ${n(shown)}`;
}

function singular(noun: string) {
  return noun.endsWith("ies") ? `${noun.slice(0, -3)}y` : noun.endsWith("s") ? noun.slice(0, -1) : noun;
}
