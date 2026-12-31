import { matchesWords, normalizeSearch, searchWords } from "@/lib/text-search";

/**
 * "Recent first" for pickers: the ids someone picked lately, kept on this device (localStorage).
 * Nothing is sent anywhere; an id that no longer exists is just skipped.
 */

const PREFIX = "orion:recent:";
export const RECENT_MAX = 8;

export function readRecent(key: string): string[] {
  if (typeof window === "undefined") return [];
  try {
    const v = JSON.parse(localStorage.getItem(PREFIX + key) ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/** Most recent first, no repeats, at most RECENT_MAX. Pure (exported for tests). */
export function withRecent(list: string[], picked: string | string[], max = RECENT_MAX): string[] {
  const add = (Array.isArray(picked) ? picked : [picked]).filter(Boolean);
  return [...add, ...list.filter((id) => !add.includes(id))].slice(0, max);
}

export function pushRecent(key: string, picked: string | string[]) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(withRecent(readRecent(key), picked)));
  } catch {
    /* storage full or unavailable */
  }
}

export type Searchable = { id: string; label: string; sub?: string | null; keywords?: string | null };

/**
 * Search: every word must appear in the label, sub-line or keywords; names that start with the
 * search come first. No search: recent ones first (in the order picked), then the rest A–Z.
 */
export function searchItems<T extends Searchable>(items: T[], query: string, recent: string[] = []): { recent: T[]; rest: T[] } {
  const words = searchWords(query);
  if (!words.length) {
    const byId = new Map(items.map((i) => [i.id, i]));
    const rec = recent.map((id) => byId.get(id)).filter((x): x is T => !!x);
    const recIds = new Set(rec.map((r) => r.id));
    return { recent: rec, rest: items.filter((i) => !recIds.has(i.id)).sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true })) };
  }
  const hits = items.filter((i) => matchesWords(`${i.label} ${i.sub ?? ""} ${i.keywords ?? ""}`, words));
  const first = words[0];
  const rank = (i: T) => {
    const label = normalizeSearch(i.label);
    return label.startsWith(first) ? 0 : label.split(" ").some((p) => p.startsWith(first)) ? 1 : 2;
  };
  return { recent: [], rest: hits.sort((a, b) => rank(a) - rank(b) || a.label.localeCompare(b.label, undefined, { numeric: true })) };
}
