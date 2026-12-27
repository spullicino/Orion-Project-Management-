/**
 * Suggesting which Aftersales customer is the same company as a project Client
 * (database update 0069). Pure, so it can be tested; an admin confirms every match.
 */

const NOISE = new Set(["ltd", "limited", "plc", "co", "company", "the", "and", "group", "holdings", "malta", "llc", "inc"]);

/** "The Solair Developments Ltd." → ["solair", "developments"] */
export function nameWords(name: string): string[] {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter((w) => w && !NOISE.has(w));
}

/** 0–1: how alike two names are. 1 = the same once "Ltd", capitals and punctuation are ignored. */
export function nameScore(a: string, b: string): number {
  const x = nameWords(a);
  const y = nameWords(b);
  if (!x.length || !y.length) return a.trim().toLowerCase() === b.trim().toLowerCase() ? 1 : 0;
  if (x.join(" ") === y.join(" ")) return 1;
  const xs = new Set(x);
  const ys = new Set(y);
  const common = [...xs].filter((w) => ys.has(w)).length;
  if (!common) return 0;
  // All words of the shorter name are in the longer one ("Solair" ↔ "Solair Owners Association").
  if (common === Math.min(xs.size, ys.size)) return 0.8;
  return common / new Set([...xs, ...ys]).size;
}

export type MatchCandidate = { id: string; name: string; client_id: string | null };

/** The likeliest customers for a client, best first (at most `max`, score ≥ 0.5). */
export function suggestCustomers<C extends MatchCandidate>(clientName: string, customers: C[], max = 3): (C & { score: number })[] {
  return customers
    .map((c) => ({ ...c, score: nameScore(clientName, c.name) }))
    .filter((c) => c.score >= 0.5)
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
    .slice(0, max);
}
