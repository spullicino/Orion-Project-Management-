/**
 * CRM base (Prompt 24A, database update 0076): labels, the follow-up groups and the timeline's kinds.
 * No server code here, so pages, components and tests share it.
 */
/** The same levels as Admin → Modules (src/lib/modules.ts is server-only). */
type ModuleLevel = "agent" | "viewer" | "manager";

export type AccountType = "client" | "prospect" | "authority" | "developer" | "contractor" | "supplier" | "partner";
export const ACCOUNT_TYPES: { value: AccountType; label: string }[] = [
  { value: "client", label: "Client" },
  { value: "prospect", label: "Prospect" },
  { value: "authority", label: "Public authority" },
  { value: "developer", label: "Developer" },
  { value: "contractor", label: "Contractor" },
  { value: "supplier", label: "Supplier" },
  { value: "partner", label: "Partner / JV" },
];
export type AccountStatus = "active" | "dormant" | "archived";
export const ACCOUNT_STATUSES: { value: AccountStatus; label: string }[] = [
  { value: "active", label: "Active" },
  { value: "dormant", label: "Dormant" },
  { value: "archived", label: "Archived" },
];
export type AccountSource = "referral" | "website" | "tender" | "repeat" | "walk_in" | "portal" | "import" | "other";
export const ACCOUNT_SOURCES: { value: AccountSource; label: string }[] = [
  { value: "referral", label: "Referral" },
  { value: "website", label: "Website" },
  { value: "tender", label: "Tender" },
  { value: "repeat", label: "Repeat client" },
  { value: "walk_in", label: "Walk-in / phone" },
  { value: "portal", label: "Portal" },
  { value: "import", label: "Imported" },
  { value: "other", label: "Other" },
];

export type ContactRole = "decision_maker" | "technical" | "finance" | "site" | "procurement" | "other";
export const CONTACT_ROLES: { value: ContactRole; label: string }[] = [
  { value: "decision_maker", label: "Decision maker" },
  { value: "technical", label: "Technical" },
  { value: "finance", label: "Finance / accounts" },
  { value: "procurement", label: "Procurement" },
  { value: "site", label: "On site" },
  { value: "other", label: "Other" },
];
export type Channel = "email" | "phone" | "whatsapp" | "portal";
export const CHANNELS: { value: Channel; label: string }[] = [
  { value: "email", label: "Email" },
  { value: "phone", label: "Phone" },
  { value: "whatsapp", label: "WhatsApp" },
  { value: "portal", label: "Portal" },
];
export type ConsentSource = "verbal" | "written" | "email" | "portal" | "form";
export const CONSENT_SOURCES: { value: ConsentSource; label: string }[] = [
  { value: "verbal", label: "Said so (verbal)" },
  { value: "written", label: "In writing" },
  { value: "email", label: "By email" },
  { value: "portal", label: "On the portal" },
  { value: "form", label: "On a form" },
];
export type SiteContactRole = "caretaker" | "tenant" | "facility_manager" | "owner" | "site_manager" | "other";
export const SITE_CONTACT_ROLES: { value: SiteContactRole; label: string }[] = [
  { value: "caretaker", label: "Caretaker" },
  { value: "facility_manager", label: "Facility manager" },
  { value: "site_manager", label: "Site manager" },
  { value: "tenant", label: "Tenant" },
  { value: "owner", label: "Owner" },
  { value: "other", label: "Other" },
];

export type ActivityKind = "note" | "call" | "email" | "meeting" | "site_visit" | "follow_up";
export const ACTIVITY_KINDS: { value: ActivityKind; label: string; verb: string }[] = [
  { value: "note", label: "Note", verb: "Add note" },
  { value: "call", label: "Call", verb: "Log call" },
  { value: "email", label: "Email", verb: "Log email" },
  { value: "meeting", label: "Meeting", verb: "Log meeting" },
  { value: "site_visit", label: "Site visit", verb: "Log site visit" },
  { value: "follow_up", label: "Follow-up", verb: "Add follow-up" },
];

/** Every kind of entry on the client timeline (crm_timeline in the database), with its label. */
export const TIMELINE_KINDS: Record<string, string> = {
  note: "Note",
  call: "Call",
  email: "Email",
  meeting: "Meeting",
  site_visit: "Site visit",
  follow_up: "Follow-up",
  ticket: "Ticket",
  email_in: "Email in",
  portal: "Portal",
  reply: "Reply",
  visit: "Visit",
  booking: "Booked visit",
  maintenance: "Maintenance",
  project: "Project",
  document: "Document",
  opportunity: "Opportunity",
};
/** Filter chips on the timeline: which kinds each shows. */
export const TIMELINE_FILTERS: { key: string; label: string; kinds: string[] }[] = [
  { key: "all", label: "All", kinds: [] },
  { key: "notes", label: "Notes & calls", kinds: ["note", "call", "email", "meeting", "site_visit"] },
  { key: "follow_ups", label: "Follow-ups", kinds: ["follow_up"] },
  { key: "opportunities", label: "Opportunities", kinds: ["opportunity"] },
  { key: "messages", label: "Messages", kinds: ["email_in", "portal", "reply"] },
  { key: "work", label: "Tickets & visits", kinds: ["ticket", "visit", "booking", "maintenance"] },
  { key: "projects", label: "Projects & files", kinds: ["project", "document"] },
];
export const timelineFilter = (key: string | null | undefined) => TIMELINE_FILTERS.find((f) => f.key === key) ?? TIMELINE_FILTERS[0];
export const inFilter = (kind: string, key: string | null | undefined) => {
  const f = timelineFilter(key);
  return !f.kinds.length || f.kinds.includes(kind);
};

export type TimelineEntry = { at: string; kind: string; ref: string; title: string; detail: string | null; link: string; actor: string | null; due_at: string | null; done: boolean | null };

// ------------------------------------------------------------------ Follow-ups
export type FollowUpGroup = "overdue" | "today" | "week" | "later";
export const FOLLOW_UP_GROUPS: { key: FollowUpGroup; label: string }[] = [
  { key: "overdue", label: "Overdue" },
  { key: "today", label: "Today" },
  { key: "week", label: "This week" },
  { key: "later", label: "Later" },
];
const maltaDay = (ms: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Malta" }).format(new Date(ms));
/** Which group a follow-up is in, by Malta time: past its time = overdue; later today = today; within 7 days = this week. */
export function followUpGroup(dueIso: string, nowMs: number): FollowUpGroup {
  const due = Date.parse(dueIso);
  if (due < nowMs) return "overdue";
  const today = maltaDay(nowMs);
  const day = maltaDay(due);
  if (day === today) return "today";
  const weekEnd = maltaDay(nowMs + 7 * 86400000);
  return day <= weekEnd ? "week" : "later";
}
/** Needs attention: 3 days late or more is High, otherwise Medium. */
export const FOLLOW_UP_LATE_DAYS = 3;
export const followUpSeverity = (dueIso: string, nowMs: number): "high" | "medium" => (nowMs - Date.parse(dueIso) >= FOLLOW_UP_LATE_DAYS * 86400000 ? "high" : "medium");

export type FollowUp = { id: string; subject: string; body: string | null; due_at: string; assigned_to: string | null; assignee: string | null; customer_id: string; customer: string; contact: string | null; created_by: string | null };
export function groupFollowUps<T extends Pick<FollowUp, "due_at">>(items: T[], nowMs: number) {
  const out: Record<FollowUpGroup, T[]> = { overdue: [], today: [], week: [], later: [] };
  for (const i of [...items].sort((a, b) => a.due_at.localeCompare(b.due_at))) out[followUpGroup(i.due_at, nowMs)].push(i);
  return out;
}
/** The Next action box: the earliest open follow-up. */
export const nextAction = <T extends Pick<FollowUp, "due_at">>(items: T[]) => [...items].sort((a, b) => a.due_at.localeCompare(b.due_at))[0] ?? null;

export type FollowUpScope = "mine" | "team" | "all";
export const FOLLOW_UP_SCOPES: { key: FollowUpScope; label: string }[] = [
  { key: "mine", label: "Mine" },
  { key: "team", label: "Assigned by me" },
  { key: "all", label: "Everyone's" },
];
export const pickFollowUpScope = (v: string | undefined): FollowUpScope => FOLLOW_UP_SCOPES.find((s) => s.key === v)?.key ?? "mine";
/** 24E: the scope to open on — the address, then the one last used on this device, then Everyone's for CRM managers (Mine for others). */
export const FOLLOW_UP_SCOPE_COOKIE = "orion-fu-scope";
export function defaultFollowUpScope(fromUrl: string | undefined, remembered: string | undefined, manager: boolean): FollowUpScope {
  const known = (v?: string) => FOLLOW_UP_SCOPES.some((s) => s.key === v);
  if (known(fromUrl)) return fromUrl as FollowUpScope;
  if (known(remembered)) return remembered as FollowUpScope;
  return manager ? "all" : "mine";
}
/** Follow-ups matching the search (subject, client, contact, who it's for), accents and case ignored. */
export function searchFollowUps<T extends Pick<FollowUp, "subject" | "customer" | "contact" | "assignee">>(items: T[], q: string): T[] {
  const f = (v: string) => v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const w = f(q.trim());
  if (!w) return items;
  return items.filter((i) => f(`${i.subject} ${i.customer} ${i.contact ?? ""} ${i.assignee ?? ""}`).includes(w));
}

// ------------------------------------------------------------------ Data quality
export type QualityKind = "no_contact" | "no_owner" | "no_type" | "contact_unreachable" | "ticket_no_client" | "project_no_client" | "duplicate" | "site_duplicate";
export const QUALITY_KINDS: { key: QualityKind; label: string; fix: string }[] = [
  { key: "duplicate", label: "Possible duplicates", fix: "Compare" },
  { key: "site_duplicate", label: "Client that looks like a site", fix: "Compare" },
  { key: "no_contact", label: "Clients with no contact", fix: "Add contact" },
  { key: "contact_unreachable", label: "Contacts with no email or phone", fix: "Add details" },
  { key: "no_owner", label: "Clients with no owner", fix: "Set owner" },
  { key: "no_type", label: "Clients with no account type", fix: "Set type" },
  { key: "ticket_no_client", label: "Tickets with no client", fix: "Open ticket" },
  { key: "project_no_client", label: "Projects with no client", fix: "Open project" },
];
export type QualityItem = { kind: QualityKind; ref: string; title: string; detail: string | null; link: string };
export function groupQuality(items: QualityItem[]) {
  return QUALITY_KINDS.map((k) => ({ ...k, items: items.filter((i) => i.kind === k.key) })).filter((g) => g.items.length);
}

/** Short names for a client's issue chips (priority order: duplicates, contacts, owner, type). */
export const QUALITY_SHORT: Record<QualityKind, string> = {
  duplicate: "Possible duplicate",
  site_duplicate: "Looks like a site",
  no_contact: "No contact",
  contact_unreachable: "Contact unreachable",
  no_owner: "No owner",
  no_type: "No type",
  ticket_no_client: "Ticket with no client",
  project_no_client: "Project with no client",
};
const RANK = Object.fromEntries(QUALITY_KINDS.map((k, n) => [k.key, n])) as Record<QualityKind, number>;
const UUID_IN = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

export type QualityIssue = { kind: QualityKind; evidence: string; link: string; /** Duplicates: the other client. */ other?: { id: string; name: string } };
export type QualityClient = { id: string; name: string; issues: QualityIssue[] };

/**
 * The queue by client: one row per client with every issue (duplicates and missing contacts first, then
 * owner, then type) and what was found. Tickets and projects with no client are listed apart. The count is
 * clients, not issues — a client missing a contact, an owner and a type is one to fix, not three.
 */
export function qualityByClient(items: QualityItem[]): { clients: QualityClient[]; orphans: QualityItem[] } {
  const by = new Map<string, QualityClient>();
  const add = (id: string, name: string, issue: QualityIssue) => {
    const c = by.get(id) ?? { id, name, issues: [] };
    if (!c.issues.some((i) => i.kind === issue.kind && i.other?.id === issue.other?.id && i.evidence === issue.evidence)) c.issues.push(issue);
    by.set(id, c);
  };
  const orphans: QualityItem[] = [];
  for (const i of items) {
    if (i.kind === "ticket_no_client" || i.kind === "project_no_client") {
      orphans.push(i);
      continue;
    }
    if (i.kind === "duplicate" || i.kind === "site_duplicate") {
      const [a, b] = i.link.match(UUID_IN) ?? [];
      if (!a || !b) continue;
      const [an, bn] = i.kind === "duplicate" ? splitPair(i.title) : [i.title, i.detail?.replace(/^.*?site of /, "").replace(/ —.*$/, "") ?? ""];
      add(a, an, { kind: i.kind, evidence: i.detail ?? "", link: i.link, other: { id: b, name: bn } });
      if (i.kind === "duplicate") add(b, bn, { kind: i.kind, evidence: i.detail ?? "", link: i.link, other: { id: a, name: an } });
      continue;
    }
    const id = (i.link.match(UUID_IN) ?? [])[0];
    if (!id) continue;
    const name = i.kind === "contact_unreachable" ? (i.detail ?? "").replace(/ · no email or phone$/, "") : i.title;
    add(id, name, { kind: i.kind, evidence: i.kind === "contact_unreachable" ? `${i.title}: no email or phone` : (i.detail ?? ""), link: i.link });
  }
  const clients = [...by.values()].map((c) => ({ ...c, issues: c.issues.sort((x, y) => RANK[x.kind] - RANK[y.kind]) }));
  clients.sort((x, y) => RANK[x.issues[0].kind] - RANK[y.issues[0].kind] || y.issues.length - x.issues.length || x.name.localeCompare(y.name));
  return { clients, orphans };
}
const splitPair = (t: string): [string, string] => {
  const k = t.indexOf(" / ");
  return k < 0 ? [t, ""] : [t.slice(0, k), t.slice(k + 3)];
};

const foldName = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\b(ltd|limited|plc|co|company)\b/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/**
 * A client created for what is really a site of another client ("Mater Dei car park" as its own client,
 * when Mater Dei has a site of that name): same name, or the same address, as a site of someone else.
 * Pairs marked "Not the same" are left out. Returned as queue items (compare and merge as duplicates).
 */
export function siteAsClientDuplicates(
  clients: { id: string; name: string; address?: string | null }[],
  sites: { customer_id: string; name: string; address: string | null }[],
  notSame: { a: string; b: string }[] = [],
): QualityItem[] {
  const names = new Map(clients.map((c) => [c.id, c.name]));
  const skip = new Set(notSame.map((p) => [p.a, p.b].sort().join(":")));
  const byName = new Map<string, { customer_id: string; name: string }[]>();
  const byAddr = new Map<string, { customer_id: string; name: string }[]>();
  for (const s of sites) {
    if (!names.has(s.customer_id)) continue;
    const n = foldName(s.name);
    if (n.length >= 4) byName.set(n, [...(byName.get(n) ?? []), s]);
    const ad = s.address ? foldName(s.address) : "";
    if (ad.length >= 8) byAddr.set(ad, [...(byAddr.get(ad) ?? []), s]);
  }
  const out: QualityItem[] = [];
  const seen = new Set<string>();
  for (const c of clients) {
    const hits = [...(byName.get(foldName(c.name)) ?? []).map((s) => ({ s, why: "same name" })), ...(c.address ? (byAddr.get(foldName(c.address)) ?? []).map((s) => ({ s, why: "same address" })) : [])];
    for (const { s, why } of hits) {
      if (s.customer_id === c.id) continue;
      const key = [c.id, s.customer_id].sort().join(":");
      if (skip.has(key) || seen.has(key)) continue;
      seen.add(key);
      const owner = names.get(s.customer_id) ?? "";
      out.push({ kind: "site_duplicate", ref: c.id, title: c.name, detail: `A site of ${owner} — “${s.name}”, ${why}`, link: `/crm/data-quality?a=${c.id}&b=${s.customer_id}` });
    }
  }
  return out;
}

// ------------------------------------------------------------------ Who can do what (the same as app.crm_level())
export const canEditCrm = (level: ModuleLevel | null) => level === "agent" || level === "manager";
export const isCrmManager = (level: ModuleLevel | null) => level === "manager";

/** The client page's one Edit menu opens the Account card's editor (24E). */
export const EDIT_ACCOUNT_EVENT = "orion:edit-account";
/** …and its + Follow-up opens the timeline's form (detail: the activity kind). */
export const LOG_ACTIVITY_EVENT = "orion:log-activity";

// ------------------------------------------------------------------ Menu
export const CRM_PATHS = { pipeline: "/crm", tenders: "/tenders", quotes: "/crm/quotes", clients: "/clients", followUps: "/crm/follow-ups", quality: "/crm/data-quality", categories: "/crm/categories" } as const;

/** Tags typed as "VIP, Sliema" → ["VIP", "Sliema"]: trimmed, no repeats (case ignored), at most 20 of 40 characters. */
export function parseTags(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of text.split(/[,;\n]/)) {
    const t = raw.trim().slice(0, 40);
    if (!t || seen.has(t.toLowerCase())) continue;
    seen.add(t.toLowerCase());
    out.push(t);
  }
  return out.slice(0, 20);
}

// ------------------------------------------------------------------ Malta time for the forms
const offsetMin = (ms: number) => {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Malta", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(new Date(ms))
      .map((x) => [x.type, x.value]),
  );
  return Math.round((Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - Math.floor(ms / 60000) * 60000) / 60000);
};
/** "2027-03-28T09:30" typed in Malta → the moment (ISO), summer time included. null when it isn't a time. */
export function maltaLocalToIso(v: string | null | undefined): string | null {
  if (!v) return null;
  if (/[zZ]|[+-]\d\d:?\d\d$/.test(v)) return Number.isNaN(Date.parse(v)) ? null : new Date(v).toISOString();
  const m = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}):(\d{2}))?$/.exec(v);
  if (!m) return null;
  const guess = Date.parse(`${m[1]}T${m[2] ?? "09"}:${m[3] ?? "00"}:00Z`);
  if (Number.isNaN(guess)) return null;
  let ms = guess - offsetMin(guess) * 60000;
  ms = guess - offsetMin(ms) * 60000; // the day the clocks change
  return new Date(ms).toISOString();
}
/** The moment as Malta "YYYY-MM-DDTHH:MM", for a datetime-local box. */
export function isoToMaltaLocal(iso: string | null | undefined): string {
  if (!iso) return "";
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return "";
  return new Date(ms + offsetMin(ms) * 60000).toISOString().slice(0, 16);
}
/** "Tue 5 Jan, 09:30" in Malta time. */
export const maltaWhen = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Malta", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));
