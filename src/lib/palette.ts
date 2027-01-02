// What Ctrl K / ⌘K shows: create actions, places, your assigned work, recent and search results.
import { isOpenTask } from "@/lib/board";
import { ticketRef } from "@/lib/aftersales";
import { exactRef, fold, groupHits, looksLikeCode, type SearchHit, type SearchKind } from "@/lib/search";
import { TICKET_STATUS } from "@/lib/status";
import type { MyTask } from "@/types/board";

export type PaletteItem =
  | { type: "create"; id: string; title: string; subtitle: string; href: string; key: string }
  | { type: "nav"; id: string; title: string; subtitle?: string; href: string }
  | { type: "record"; id: string; hit: SearchHit };
/** `empty`: shown (not selectable) when a section that always appears has nothing in it yet. */
export type PaletteSection = { key: string; label: string; items: PaletteItem[]; empty?: string };

export type PaletteAction = { key: string; label: string; description: string; href: string };
export type PaletteDest = { href: string; label: string; description?: string };

/** "Ticket", "Task"… shown beside mixed results (Recent, Assigned to me). */
export const KIND_LABEL: Record<SearchKind, string> = {
  ticket: "Ticket",
  customer: "Client",
  site: "Site",
  contact: "Contact",
  project: "Project",
  task: "Task",
  material: "Material request",
  opportunity: "Opportunity",
  quote: "Quote",
  tender: "Tender",
  follow_up: "Follow-up",
  help: "Help",
};

/** Command wording ("Create task", "Add daily update"…). */
const VERB: Record<string, string> = {
  task: "Create task",
  ticket: "Create ticket",
  daily: "Add daily update",
  material: "Request material",
  visit: "Book visit",
  project: "Create project",
  customer: "Add client",
};
export const commandTitle = (a: PaletteAction) => VERB[a.key] ?? `Create ${a.label.toLowerCase()}`;

const matches = (q: string, ...texts: (string | undefined)[]) => {
  const words = fold(q).split(/\s+/).filter(Boolean);
  const hay = fold(texts.filter(Boolean).join(" "));
  return words.length > 0 && words.every((w) => hay.includes(w));
};

/**
 * The list in order. Before typing: Create, Assigned to me, Recent, Go to.
 * While typing: matching commands and places first, then records grouped by type.
 */
export function paletteSections(o: {
  query: string;
  actions: PaletteAction[];
  destinations: PaletteDest[];
  assigned: SearchHit[];
  /** Assigned work still loading (null: couldn't be loaded). */
  assignedState?: "loading" | "ready" | "error";
  /** How many open items My Tasks lists for me (null: unknown) — shown, with a link to see them all. */
  assignedTotal?: number | null;
  recent: SearchHit[];
  results: SearchHit[];
}): PaletteSection[] {
  const create = (a: PaletteAction): PaletteItem => ({ type: "create", id: `create:${a.key}`, title: commandTitle(a), subtitle: a.description, href: a.href, key: a.key });
  const nav = (d: PaletteDest): PaletteItem => ({ type: "nav", id: `nav:${d.href}`, title: d.label, subtitle: d.description, href: d.href });
  const record = (h: SearchHit): PaletteItem => ({ type: "record", id: `${h.kind}:${h.id}`, hit: h });
  const q = o.query.trim();
  const out: PaletteSection[] = [];
  if (!q) {
    // These four always show, so you can see what's there (or why nothing is).
    out.push({ key: "create", label: "Create", items: o.actions.map(create), empty: "Nothing you can create here — ask a manager if you need to." });
    const state = o.assignedState ?? "ready";
    const total = o.assignedTotal ?? null;
    const more: PaletteItem[] = total !== null && total > o.assigned.length ? [{ type: "nav", id: "nav:/my-tasks#all", title: `See all ${total} in My Tasks`, href: "/my-tasks" }] : [];
    out.push({
      key: "assigned",
      label: total !== null ? `Assigned to me (${total})` : "Assigned to me",
      items: [...o.assigned.map(record), ...more],
      empty: state === "loading" ? "Loading your tasks and tickets…" : state === "error" ? "Couldn't load your tasks — check your connection, or open My Tasks." : "Nothing open is assigned to you.",
    });
    out.push({ key: "recent", label: "Recent", items: o.recent.map(record), empty: "Nothing yet — things you open from search show here." });
    out.push({ key: "nav", label: "Go to", items: o.destinations.map(nav) });
    return out.filter((s) => s.items.length || s.empty);
  } else {
    out.push({ key: "create", label: "Create", items: o.actions.filter((a) => matches(q, commandTitle(a), a.label, a.description)).slice(0, 4).map(create) });
    out.push({ key: "nav", label: "Go to", items: o.destinations.filter((d) => matches(q, d.label, d.description)).slice(0, 5).map(nav) });
    const groups = groupHits(o.results);
    // A project code ("OG5376"): the project itself goes first, above tasks that mention it.
    const p = groups.findIndex((g) => g.key === "projects");
    if (looksLikeCode(q) && p > 0 && groups[p].hits[0].score >= 0.9 && !(groups[0].hits[0]?.score >= 2)) groups.unshift(...groups.splice(p, 1));
    for (const g of groups) out.push({ key: g.key, label: g.label, items: g.hits.map(record) });
    // 24E: an exact reference (TND-101, OPP-12, OGT-1024) opens at the top — above Create and Go to.
    const ref = exactRef(q) ? out.findIndex((s) => s.items[0]?.type === "record" && s.items[0].hit.score >= 3) : -1;
    if (ref > 0) out.unshift(...out.splice(ref, 1));
  }
  return out.filter((s) => s.items.length);
}

/** Arrow keys, Home and End over n rows (wrapping round at the ends). */
export function nextIndex(i: number, key: string, n: number): number {
  if (n <= 0) return 0;
  if (key === "ArrowDown") return (i + 1) % n;
  if (key === "ArrowUp") return (i - 1 + n) % n;
  if (key === "Home") return 0;
  if (key === "End") return n - 1;
  return i;
}

/** Your open tasks (soonest due first) as palette rows: project · status · due date. */
export function assignedTaskHits(tasks: MyTask[], max = 5): SearchHit[] {
  return tasks
    .filter(isOpenTask)
    .slice(0, max)
    .map((t) => ({
      kind: "task" as const,
      id: t.id,
      title: t.title,
      subtitle: [t.project.name, t.status?.name, t.due_date ? `due ${t.due_date.slice(8, 10)}/${t.due_date.slice(5, 7)}` : null].filter(Boolean).join(" · "),
      link: `/projects/${t.project_id}/board?task=${t.id}`,
      score: 0,
    }));
}

/** General tasks given to me (open), as palette rows. */
export function generalTaskHits(tasks: { id: string; title: string; due_date: string | null; client: { name: string } | null }[], max = 2): SearchHit[] {
  return tasks.slice(0, max).map((t) => ({
    kind: "task" as const,
    id: t.id,
    title: t.title,
    subtitle: [t.client?.name ?? "General task", t.due_date ? `due ${t.due_date.slice(8, 10)}/${t.due_date.slice(5, 7)}` : null].filter(Boolean).join(" · "),
    link: `/my-tasks?general=${t.id}`,
    score: 0,
  }));
}

/** Your open tickets as palette rows, worded like search results. */
export function assignedTicketHits(tickets: { id: string; number: number; subject: string; status: keyof typeof TICKET_STATUS }[]): SearchHit[] {
  return tickets.map((t) => ({ kind: "ticket" as const, id: t.id, title: `${ticketRef(t.number)} · ${t.subject}`, subtitle: TICKET_STATUS[t.status]?.label ?? null, link: `/aftersales/tickets/${t.number}`, score: 0 }));
}
