/**
 * Search everywhere (database update 0071): grouping the results, and
 * matching the Help guides (in the browser). Pure, so it can be tested.
 */
import type { AppRole } from "@/types/database";

export type SearchKind = "ticket" | "customer" | "site" | "contact" | "project" | "task" | "material" | "help";
export type SearchHit = { kind: SearchKind; id: string; title: string; subtitle: string | null; link: string; score: number };

/** Tickets and customers first (most looked for), then projects, tasks, materials, help. */
export const SEARCH_GROUPS: { key: string; label: string; kinds: SearchKind[] }[] = [
  { key: "tickets", label: "Tickets", kinds: ["ticket"] },
  { key: "customers", label: "Customers & sites", kinds: ["customer", "site", "contact"] },
  { key: "projects", label: "Projects", kinds: ["project"] },
  { key: "tasks", label: "Tasks", kinds: ["task"] },
  { key: "materials", label: "Material requests", kinds: ["material"] },
  { key: "help", label: "Help", kinds: ["help"] },
];

/** "Żammit" → "zammit": capitals and accents don't matter (like the database's app.fold). */
export function fold(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ħ/gi, "h")
    .replace(/ı/g, "i")
    .toLowerCase();
}

/** Results in display order: groups in SEARCH_GROUPS order, best first inside each; an exact ticket number on top. */
export function groupHits(hits: SearchHit[]): { key: string; label: string; hits: SearchHit[] }[] {
  const groups = SEARCH_GROUPS.map((g) => ({
    key: g.key,
    label: g.label,
    hits: hits
      .filter((h) => g.kinds.includes(h.kind))
      .sort((a, b) => b.score - a.score || a.title.localeCompare(b.title))
      .slice(0, g.key === "customers" ? 8 : 6),
  })).filter((g) => g.hits.length);
  // "#12" or "OGT-1010": the exact match's group goes first.
  const exact = groups.findIndex((g) => g.hits[0]?.score >= 2);
  if (exact > 0) groups.unshift(...groups.splice(exact, 1));
  return groups;
}

type HelpLike = { id: string; title: string; summary: string; minRole?: AppRole; guides: { title: string; minRole?: AppRole }[] };

/** Help guides whose title (or topic) has every word typed. */
export function helpHits(topics: HelpLike[], q: string, can: (min?: AppRole) => boolean, max = 4): SearchHit[] {
  const words = fold(q).split(/\s+/).filter((w) => w.length >= 2);
  if (!words.length) return [];
  const out: SearchHit[] = [];
  for (const t of topics) {
    if (!can(t.minRole)) continue;
    for (const g of t.guides) {
      if (!can(g.minRole)) continue;
      const hay = fold(`${g.title} ${t.title}`);
      if (words.every((w) => hay.includes(w))) {
        out.push({ kind: "help", id: `${t.id}:${g.title}`, title: g.title, subtitle: t.title, link: `/help#${t.id}`, score: fold(g.title).includes(words.join(" ")) ? 0.9 : 0.6 });
      }
    }
  }
  return out.sort((a, b) => b.score - a.score).slice(0, max);
}

/** Recent searches kept on this device (the results that were opened). */
export const RECENT_KEY = "orion.search.recent";
export function addRecent(list: SearchHit[], hit: SearchHit, max = 6): SearchHit[] {
  return [hit, ...list.filter((h) => h.link !== hit.link)].slice(0, max);
}
export function readRecent(raw: string | null): SearchHit[] {
  try {
    const v = JSON.parse(raw ?? "[]");
    return Array.isArray(v) ? v.filter((h) => h && typeof h.link === "string" && h.link.startsWith("/") && !h.link.startsWith("//") && typeof h.title === "string").slice(0, 6) : [];
  } catch {
    return [];
  }
}
