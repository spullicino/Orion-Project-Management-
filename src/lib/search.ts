/**
 * Search everywhere (database update 0071): grouping the results, and
 * matching the Help guides (in the browser). Pure, so it can be tested.
 */
import { codeAndName } from "@/lib/utils";
import type { AppRole } from "@/types/database";

export type SearchKind = "ticket" | "customer" | "site" | "contact" | "project" | "task" | "material" | "opportunity" | "quote" | "tender" | "follow_up" | "help";
export type SearchHit = { kind: SearchKind; id: string; title: string; subtitle: string | null; link: string; score: number };

/** Tickets and customers first (most looked for), then projects, tasks, materials, help. */
export const SEARCH_GROUPS: { key: string; label: string; kinds: SearchKind[] }[] = [
  { key: "tickets", label: "Tickets", kinds: ["ticket"] },
  { key: "customers", label: "Clients & sites", kinds: ["customer", "site", "contact"] },
  { key: "opportunities", label: "Opportunities", kinds: ["opportunity"] },
  { key: "quotes", label: "Quotes", kinds: ["quote"] },
  { key: "tenders", label: "Tenders", kinds: ["tender"] },
  { key: "follow_ups", label: "Follow-ups", kinds: ["follow_up"] },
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
/**
 * Search results as shown. The database writes a project as "CODE – name"; when the name already has the
 * code ("OG5376 – OG5376 Fit-out"), just the name (Prompt 16B).
 */
export function tidyHit(h: SearchHit): SearchHit {
  // Clients, sites and contacts open the client's page (/clients/<id>) directly — not through the old
  // Aftersales address, which CRM users without Aftersales can't open (Prompt 24A).
  if (h.link.startsWith("/aftersales/customers/")) h = { ...h, link: h.link.replace("/aftersales/customers/", "/clients/") };
  if (h.kind !== "project") return h;
  const m = /^(.+?) – (.+)$/.exec(h.title);
  return m && extraCodeGone(m[2], m[1]) ? { ...h, title: m[2] } : h;
}
const extraCodeGone = (name: string, code: string) => name.toLowerCase().includes(code.trim().toLowerCase());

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
  // A weak first group (only an address or a loose match, < 0.7) never sits above a name that starts with
  // what was typed (≥ 0.9): "vallet" → the Valletta project, not a site in Valletta (Prompt 16).
  else if (groups.length > 1 && groups[0].hits[0].score < 0.7) {
    const strong = groups.findIndex((g) => g.hits[0].score >= 0.9);
    if (strong > 0) groups.unshift(...groups.splice(strong, 1));
  }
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

/** A reference typed exactly ("TND-101", "opp 12", "OGT1024", "quo1001") → its canonical form, or null (24E, 25A). */
export function exactRef(q: string): string | null {
  const m = /^(tnd|opp|ogt|quo)[\s_-]?(\d{1,8})$/i.exec(q.trim());
  return m ? `${m[1].toUpperCase()}-${Number(m[2])}` : null;
}
/** The record whose reference is exactly what was typed goes first (score 3), never TND-1010 for TND-101. */
export function rankExactRef(hits: SearchHit[], q: string): SearchHit[] {
  const ref = exactRef(q);
  if (!ref) return hits;
  const re = new RegExp(`^${ref}(?!\\d)`, "i");
  return hits.map((h) => (re.test(h.title) ? { ...h, score: Math.max(h.score, 3) } : h));
}

/** Looks like a project code ("OG5376", "val-001", "VAL 001"): letters then digits, nothing else. */
export function looksLikeCode(q: string): boolean {
  return /^[a-z]{1,8}[\s_-]?\d{1,8}$/i.test(q.trim());
}

/** The ways a code may be written in a project's code or name: "VAL 001" → ["val001", "val-001"]. */
export function codeVariants(q: string): string[] {
  const m = /^([a-z]{1,8})[\s_-]?(\d{1,8})$/i.exec(q.trim());
  if (!m) return [];
  const [l, d] = [m[1].toLowerCase(), m[2]];
  return [`${l}${d}`, `${l}-${d}`];
}

/** Project rows found by code variant, as search hits (exact code first). Skips ones search already found. */
export function projectCodeHits(rows: { id: string; code: string | null; name: string; status: string }[], q: string, already: SearchHit[]): SearchHit[] {
  const have = new Set(already.filter((h) => h.kind === "project").map((h) => h.id));
  const variants = codeVariants(q);
  const flat = (s: string | null) => fold(s ?? "").replace(/[\s_-]/g, "");
  return rows
    .filter((p) => !have.has(p.id))
    .map((p) => ({
      kind: "project" as const,
      id: p.id,
      title: codeAndName(p.name, p.code),
      subtitle: p.status.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()),
      link: `/projects/${p.id}/board`,
      score: variants.some((v) => flat(p.code) === v.replace("-", "")) ? 1 : 0.95,
    }));
}
