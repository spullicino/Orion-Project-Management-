import "server-only";
import { OPEN_STATUSES, parseTicketRef, type TicketView } from "@/lib/aftersales";
import type { createClient } from "@/lib/supabase/server";
import { fullName } from "@/lib/utils";
import { isDueSoon } from "@/lib/today";
import type { AsLookups, ProjectOption, TicketDetail, TicketRow } from "@/types/aftersales";
import type { Database, TicketPriority } from "@/types/database";
import { addDays, todayISO } from "@/lib/board";
import { sortTickets, type TicketSort } from "@/lib/list-views";
import { maltaTimeMs } from "@/lib/work";

type Db = Awaited<ReturnType<typeof createClient>>;

/** People, categories, customers, contacts and sites (Aftersales is small enough to load whole). */
export async function loadLookups(supabase: Db): Promise<AsLookups> {
  const [people, categories, customers, contacts, sites] = await Promise.all([
    supabase.rpc("module_members", { p_module: "aftersales" }),
    supabase.from("as_categories").select("id, name, active").order("position"),
    supabase.from("as_customers").select("*").order("name").limit(5000),
    supabase.from("as_contacts").select("id, customer_id, name, email, phone").order("name").limit(10000),
    supabase.from("as_sites").select("*").order("name").limit(10000),
  ]);
  return {
    people: (people.data ?? []).map((p) => ({ id: p.user_id, name: fullName(p), level: p.level === "manager" ? ("manager" as const) : ("agent" as const) })),
    categories: categories.data ?? [],
    // Merged clients (CRM, database update 0076) are kept but hidden: their links moved to the client kept.
    customers: (customers.data ?? []).filter((c) => !c.merged_into_id),
    contacts: contacts.data ?? [],
    sites: sites.data ?? [],
  };
}

export type TicketFilters = { view: TicketView; q?: string; category?: string; priority?: string; customer?: string; /** Assignee: a person's id, or "none". */ who?: string; sort?: TicketSort };
type TicketDbRow = Database["public"]["Tables"]["as_tickets"]["Row"];

/** Malta's today as [start, end) instants — the Today view. */
export function maltaDayBounds(nowMs: number): [string, string] {
  const today = todayISO(new Date(nowMs));
  return [new Date(maltaTimeMs(today, 0)).toISOString(), new Date(maltaTimeMs(addDays(today, 1), 0)).toISOString()];
}

/**
 * One query for a view + filters, used for the list AND for each tab's number (head: true), so they
 * can't disagree. `due_soon` is narrowed afterwards (isDueSoon) and has no tab number.
 */
function ticketQuery(supabase: Db, me: string, f: TicketFilters, lookups: AsLookups, nowMs: number, head: boolean) {
  let q = head ? supabase.from("as_tickets").select("id", { count: "exact", head: true }) : supabase.from("as_tickets").select("*");
  const now = new Date(nowMs).toISOString();
  const working = ["new", "assigned", "in_progress"] as const;
  if (f.view === "open") q = q.in("status", OPEN_STATUSES);
  if (f.view === "new") q = q.eq("status", "new");
  if (f.view === "mine") q = q.eq("assigned_to", me).in("status", OPEN_STATUSES);
  if (f.view === "unassigned") q = q.is("assigned_to", null).in("status", OPEN_STATUSES);
  if (f.view === "waiting") q = q.eq("status", "waiting");
  // Today (Malta): a visit booked today, or a response / fix due today.
  if (f.view === "today") {
    const [from, to] = maltaDayBounds(nowMs);
    q = q.in("status", OPEN_STATUSES).or(`and(visit_at.gte.${from},visit_at.lt.${to}),and(resolve_due.gte.${from},resolve_due.lt.${to}),and(first_response_at.is.null,first_response_due.gte.${from},first_response_due.lt.${to})`);
  }
  // Someone has it and no visit is booked (Today's "Assigned, not scheduled").
  if (f.view === "unscheduled") q = q.in("status", working).not("assigned_to", "is", null).is("visit_at", null);
  // A response or fix due within the next few hours (narrowed below with the same rule as Today).
  if (f.view === "due_soon") q = q.in("status", working).is("paused_since", null);
  if (f.view === "done") q = q.in("status", ["resolved", "closed"]);
  if (f.view === "overdue") q = q.in("status", working).is("paused_since", null).or(`and(first_response_at.is.null,first_response_due.lt.${now}),resolve_due.lt.${now}`);
  if (f.category) q = q.eq("category_id", f.category);
  if (f.priority) q = q.eq("priority", f.priority as TicketPriority);
  if (f.customer) q = q.eq("customer_id", f.customer);
  if (f.who === "none") q = q.is("assigned_to", null);
  else if (f.who && /^[0-9a-f-]{36}$/i.test(f.who)) q = q.eq("assigned_to", f.who);
  const term = f.q?.trim();
  if (term) {
    const n = parseTicketRef(term);
    if (n) q = q.eq("number", n);
    else {
      // Subject, or a customer / site whose name matches.
      const like = term.toLowerCase();
      const cust = lookups.customers.filter((c) => c.name.toLowerCase().includes(like)).map((c) => c.id);
      const site = lookups.sites.filter((s) => s.name.toLowerCase().includes(like)).map((s) => s.id);
      const safe = term.replace(/[%_,()]/g, " ");
      const ors = [`subject.ilike.%${safe}%`];
      if (cust.length) ors.push(`customer_id.in.(${cust.slice(0, 100).join(",")})`);
      if (site.length) ors.push(`site_id.in.(${site.slice(0, 100).join(",")})`);
      q = q.or(ors.join(","));
    }
  }
  return q;
}

/** The number on each view tab, with the same filters as the list (null: couldn't count). */
export async function countTicketViews(supabase: Db, me: string, f: Omit<TicketFilters, "view">, lookups: AsLookups, views: TicketView[], nowMs = Date.now()): Promise<Partial<Record<TicketView, number | null>>> {
  const res = await Promise.all(views.map((view) => ticketQuery(supabase, me, { ...f, view }, lookups, nowMs, true)));
  return Object.fromEntries(views.map((v, i) => [v, res[i].error ? null : (res[i].count ?? 0)]));
}

/** Tickets for the list. null when the database update hasn't been run. */
export async function loadTickets(supabase: Db, me: string, f: TicketFilters, lookups: AsLookups, nowMs = Date.now()): Promise<TicketRow[] | null> {
  // Oldest / newest: the database picks which 300 (the rest is ordered after loading).
  const oldest = f.sort === "oldest";
  const order = oldest || f.sort === "newest" ? "created_at" : "updated_at";
  const { data: rows, error } = await ticketQuery(supabase, me, f, lookups, nowMs, false).order(order, { ascending: oldest }).limit(300);
  if (error) return null;
  const all = (rows ?? []) as unknown as TicketDbRow[];
  const data = f.view === "due_soon" ? all.filter((t) => isDueSoon(t, nowMs)) : all;
  const name = <T extends { id: string; name: string }>(list: T[], id: string | null) => (id ? (list.find((x) => x.id === id)?.name ?? null) : null);
  const list: TicketRow[] = data.map((t) => ({
    id: t.id,
    number: t.number,
    subject: t.subject,
    status: t.status,
    priority: t.priority,
    source: t.source,
    created_at: t.created_at,
    updated_at: t.updated_at,
    last_customer_at: t.last_customer_at,
    customer: name(lookups.customers, t.customer_id),
    site: name(lookups.sites, t.site_id),
    category: name(lookups.categories, t.category_id),
    assignee: name(lookups.people, t.assigned_to),
    assigned_to: t.assigned_to,
    first_response_at: t.first_response_at,
    first_response_due: t.first_response_due ?? null,
    resolve_due: t.resolve_due ?? null,
    paused_since: t.paused_since ?? null,
    visit_at: (t as { visit_at?: string | null }).visit_at ?? null,
    visit_until: (t as { visit_until?: string | null }).visit_until ?? null,
  }));
  return sortTickets(list, f.sort ?? "updated", nowMs);
}

/** The connected support@ mailbox (null when not connected, or before database update 0035). */
/** The connected mailbox and the automatic closing email (database update 0059; null before it). */
export async function loadMailOptions(supabase: Db): Promise<{ mailbox: string | null; closingEmail: { on: boolean; text: string } | null }> {
  const { data, error } = await supabase.rpc("aftersales_mail_status");
  if (error || !data) return { mailbox: null, closingEmail: null };
  const s = data as { connected?: boolean; mailbox?: string | null; auto_resolved?: boolean; resolved_text?: string };
  return {
    mailbox: s.connected ? (s.mailbox ?? null) : null,
    closingEmail: typeof s.resolved_text === "string" ? { on: !!s.auto_resolved, text: s.resolved_text } : null,
  };
}

/** One ticket with its conversation and files. */
export async function loadTicket(supabase: Db, number: number): Promise<TicketDetail | null> {
  const { data: t } = await supabase.from("as_tickets").select("*").eq("number", number).maybeSingle();
  if (!t) return null;
  const [{ data: messages }, { data: files }] = await Promise.all([
    supabase.from("as_messages").select("id, kind, author_id, from_name, from_email, body, email_status, email_to, email_error, gmail_id, created_at").eq("ticket_id", t.id).order("created_at").order("id"),
    supabase.from("as_files").select("id, file_name, mime_type, size_bytes, uploaded_by, created_at, message_id, visit_id, file_role").eq("ticket_id", t.id).order("created_at"),
  ]);
  const ids = [...new Set([t.created_by, ...(messages ?? []).map((m) => m.author_id), ...(files ?? []).map((f) => f.uploaded_by)].filter(Boolean) as string[])];
  const { data: people } = ids.length ? await supabase.from("profiles").select("id, first_name, last_name, email").in("id", ids) : { data: [] };
  const who = new Map((people ?? []).map((p) => [p.id, fullName(p)]));
  const by = (id: string | null) => (id ? (who.get(id) ?? "Someone") : null);
  return {
    id: t.id,
    number: t.number,
    subject: t.subject,
    status: t.status,
    priority: t.priority,
    source: t.source,
    category_id: t.category_id,
    customer_id: t.customer_id,
    contact_id: t.contact_id,
    site_id: t.site_id,
    assigned_to: t.assigned_to,
    created_at: t.created_at,
    created_by: t.created_by,
    creator: by(t.created_by),
    first_response_at: t.first_response_at,
    last_customer_at: t.last_customer_at,
    resolved_at: t.resolved_at,
    closed_at: t.closed_at,
    first_response_due: t.first_response_due ?? null,
    resolve_due: t.resolve_due ?? null,
    paused_since: t.paused_since ?? null,
    visit_at: t.visit_at ?? null,
    visit_until: t.visit_until ?? null,
    messages: (messages ?? []).map((m) => ({
      id: m.id,
      kind: m.kind,
      via: m.kind !== "customer" ? null : m.gmail_id ? ("email" as const) : !m.author_id && m.from_email ? ("portal" as const) : ("staff" as const), author: by(m.author_id), from_name: m.from_name, from_email: m.from_email, body: m.body, email_status: m.email_status, email_to: m.email_to, email_error: m.email_error, created_at: m.created_at })),
    files: (files ?? []).map((f) => ({ ...f, uploader: by(f.uploaded_by) })),
  };
}

export type MyTicket = {
  number: number;
  subject: string;
  status: TicketRow["status"];
  priority: TicketRow["priority"];
  customer: string | null;
  site: string | null;
  first_response_at: string | null;
  first_response_due: string | null;
  resolve_due: string | null;
  paused_since: string | null;
  visit_at?: string | null;
  visit_until?: string | null;
};

/** Open tickets assigned to this person (for My Tasks and Home). [] without access or before update 0033. */
export async function loadMyTickets(supabase: Db, me: string): Promise<MyTicket[]> {
  const { data, error } = await supabase
    .from("as_tickets")
    .select("*")
    .eq("assigned_to", me)
    .in("status", OPEN_STATUSES)
    .order("updated_at", { ascending: false })
    .limit(100);
  if (error || !data?.length) return [];
  const customerIds = [...new Set(data.map((t) => t.customer_id).filter(Boolean) as string[])];
  const siteIds = [...new Set(data.map((t) => t.site_id).filter(Boolean) as string[])];
  const [{ data: customers }, { data: sites }] = await Promise.all([
    customerIds.length ? supabase.from("as_customers").select("id, name").in("id", customerIds) : Promise.resolve({ data: [] as { id: string; name: string }[] }),
    siteIds.length ? supabase.from("as_sites").select("id, name").in("id", siteIds) : Promise.resolve({ data: [] as { id: string; name: string }[] }),
  ]);
  const name = (list: { id: string; name: string }[] | null, id: string | null) => (id ? (list?.find((x) => x.id === id)?.name ?? null) : null);
  const due = (t: (typeof data)[number]) => (!t.first_response_at ? t.first_response_due : t.resolve_due) ?? "9999";
  return data
    .map((t) => ({
      number: t.number,
      subject: t.subject,
      status: t.status,
      priority: t.priority,
      customer: name(customers, t.customer_id),
      site: name(sites, t.site_id),
      first_response_at: t.first_response_at,
      first_response_due: t.first_response_due ?? null,
      resolve_due: t.resolve_due ?? null,
      paused_since: t.paused_since ?? null,
    visit_at: t.visit_at ?? null,
    visit_until: t.visit_until ?? null,
      _due: t.paused_since ? "9999" : due(t),
    }))
    .sort((a, b) => a._due.localeCompare(b._due))
    .map(({ _due, ...t }) => (void _due, t));
}

/**
 * Every project by name, for "Original project" and a customer's projects (database update 0070).
 * Before 0070: only the projects this person can open.
 */
export async function loadProjectOptions(supabase: Db): Promise<ProjectOption[]> {
  const { data, error } = await supabase.rpc("as_project_options");
  if (!error) return data ?? [];
  const { data: own } = await supabase.from("projects").select("id, name, code, client_id, status").eq("is_template", false).order("name");
  return (own ?? []) as ProjectOption[];
}
