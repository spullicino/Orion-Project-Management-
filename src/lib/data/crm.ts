import "server-only";
import { siteAsClientDuplicates, type FollowUp, type FollowUpScope, type QualityItem, type TimelineEntry } from "@/lib/crm";
import { createClient } from "@/lib/supabase/server";
import { fullName } from "@/lib/utils";

type Db = Awaited<ReturnType<typeof createClient>>;

/** A client's CRM details (database update 0076). */
export type CrmAccount = {
  id: string;
  name: string;
  account_type: string | null;
  status: string;
  owner_id: string | null;
  tags: string[];
  source: string | null;
  parent_id: string | null;
  vat_no: string | null;
  email: string | null;
  website: string | null;
  merged_into_id: string | null;
};
export type CrmContact = {
  id: string;
  customer_id: string;
  job_title: string | null;
  role: string | null;
  mobile: string | null;
  is_primary: boolean;
  is_billing: boolean;
  preferred_channel: string | null;
  marketing_consent: boolean;
  consent_at: string | null;
  consent_source: string | null;
};
export type SiteContact = { site_id: string; contact_id: string; role: string; note: string | null };
export type Category = { id: string; name: string; position: number; owner_id: string | null; team_id: string | null; backup_id: string | null; approver_id: string | null; archived_at: string | null };
export type Person = { id: string; name: string };

const ACCOUNT_COLS = "id, name, account_type, status, owner_id, tags, source, parent_id, vat_no, email, website, merged_into_id";
const CONTACT_COLS = "id, customer_id, job_title, role, mobile, is_primary, is_billing, preferred_channel, marketing_consent, consent_at, consent_source";

/** Staff who can own clients and follow-ups (tender-only / external people never can). */
export async function loadCrmPeople(supabase: Db): Promise<Person[]> {
  const [{ data }, crm] = await Promise.all([
    supabase.from("profiles").select("id, first_name, last_name, email, status, account_kind").eq("status", "active").order("first_name"),
    supabase.rpc("crm_people"),
  ]);
  // Only people with CRM can own a client or be given a follow-up (the database checks it too).
  const can = new Set(((crm.data ?? []) as unknown as string[]).map(String));
  return (data ?? []).filter((p) => (p.account_kind ?? "staff") === "staff" && (crm.error || can.has(p.id))).map((p) => ({ id: p.id, name: fullName(p) }));
}

/** All active staff (work categories: their people are chosen by administrators, CRM or not). */
export async function loadStaffPeople(supabase: Db): Promise<Person[]> {
  const { data } = await supabase.from("profiles").select("id, first_name, last_name, email, status, account_kind").eq("status", "active").order("first_name");
  return (data ?? []).filter((p) => (p.account_kind ?? "staff") === "staff").map((p) => ({ id: p.id, name: fullName(p) }));
}

/** Everything the Client 360 page adds for one client. */
export async function loadClient360(supabase: Db, customerId: string) {
  const [account, contacts, siteContacts, timeline, open, groups] = await Promise.all([
    supabase.from("as_customers").select(ACCOUNT_COLS).eq("id", customerId).maybeSingle(),
    supabase.from("as_contacts").select(CONTACT_COLS).eq("customer_id", customerId),
    supabase.from("as_site_contacts").select("site_id, contact_id, role, note, as_sites!inner(customer_id)").eq("as_sites.customer_id", customerId),
    supabase.rpc("crm_timeline", { p_customer: customerId, p_limit: 100 }),
    supabase
      .from("crm_activities")
      .select("id, subject, body, due_at, assigned_to, customer_id, created_by, as_contacts(name)")
      .eq("customer_id", customerId)
      .eq("kind", "follow_up")
      .is("done_at", null)
      .order("due_at"),
    supabase.from("as_customers").select("id, name, parent_id").or(`parent_id.eq.${customerId}`).is("merged_into_id", null),
  ]);
  if (account.error) return null;
  const a = account.data as CrmAccount | null;
  const parent = a?.parent_id ? ((await supabase.from("as_customers").select("id, name").eq("id", a.parent_id).maybeSingle()).data ?? null) : null;
  return {
    account: a,
    parent,
    children: (groups.data ?? []) as { id: string; name: string }[],
    contacts: (contacts.data ?? []) as CrmContact[],
    siteContacts: ((siteContacts.data ?? []) as unknown as SiteContact[]).map(({ site_id, contact_id, role, note }) => ({ site_id, contact_id, role, note })),
    timeline: (timeline.data ?? []) as TimelineEntry[],
    openFollowUps: (open.data ?? []).map((f) => ({
      id: f.id,
      subject: f.subject,
      body: f.body,
      due_at: f.due_at as string,
      assigned_to: f.assigned_to,
      assignee: null,
      customer_id: f.customer_id,
      customer: a?.name ?? "",
      contact: (f.as_contacts as unknown as { name: string } | null)?.name ?? null,
      created_by: f.created_by,
    })) as FollowUp[],
  };
}
export type Client360 = NonNullable<Awaited<ReturnType<typeof loadClient360>>>;

/** Open follow-ups: mine, the ones I gave to others, or everyone's. */
export async function loadFollowUps(supabase: Db, me: string, scope: FollowUpScope): Promise<{ ok: boolean; items: FollowUp[] }> {
  let q = supabase
    .from("crm_activities")
    .select("id, subject, body, due_at, assigned_to, customer_id, created_by, as_customers(name), as_contacts(name)")
    .eq("kind", "follow_up")
    .is("done_at", null)
    .order("due_at")
    .limit(500);
  if (scope === "mine") q = q.eq("assigned_to", me);
  else if (scope === "team") q = q.eq("created_by", me).neq("assigned_to", me);
  const { data, error } = await q;
  if (error) return { ok: false, items: [] };
  const people = new Map((await loadCrmPeople(supabase)).map((p) => [p.id, p.name]));
  return {
    ok: true,
    items: (data ?? []).map((f) => ({
      id: f.id,
      subject: f.subject,
      body: f.body,
      due_at: f.due_at as string,
      assigned_to: f.assigned_to,
      assignee: f.assigned_to ? (f.assigned_to === me ? "You" : (people.get(f.assigned_to) ?? null)) : null,
      customer_id: f.customer_id,
      customer: (f.as_customers as unknown as { name: string } | null)?.name ?? "",
      contact: (f.as_contacts as unknown as { name: string } | null)?.name ?? null,
      created_by: f.created_by,
    })),
  };
}

export async function loadDataQuality(supabase: Db): Promise<{ ok: boolean; items: QualityItem[] }> {
  const [{ data, error }, clients, sites, notSame] = await Promise.all([
    supabase.rpc("crm_data_quality", { p_limit: 200 }),
    supabase.from("as_customers").select("id, name, address").is("merged_into_id", null).neq("status", "archived").limit(5000),
    supabase.from("as_sites").select("customer_id, name, address").limit(10000),
    supabase.from("crm_not_duplicates").select("a, b").limit(5000),
  ]);
  // Clients that look like a site of another client (24E) — only when everything needed could be read.
  const siteDupes = clients.error || sites.error || notSame.error ? [] : siteAsClientDuplicates(clients.data ?? [], sites.data ?? [], notSame.data ?? []);
  return { ok: !error, items: [...((data ?? []) as QualityItem[]), ...siteDupes] };
}

export type Merge = { id: string; keep_id: string; merged_id: string; reason: string; moved: Record<string, unknown>; merged_at: string; merged_by: string | null; undone_at: string | null; keep: string; merged: string; by: string | null };
export async function loadMerges(supabase: Db): Promise<Merge[]> {
  const { data } = await supabase.from("crm_merges").select("id, keep_id, merged_id, reason, moved, merged_at, merged_by, undone_at").order("merged_at", { ascending: false }).limit(50);
  const rows = data ?? [];
  if (!rows.length) return [];
  const ids = [...new Set(rows.flatMap((r) => [r.keep_id, r.merged_id]))];
  const [{ data: names }, people] = await Promise.all([supabase.from("as_customers").select("id, name").in("id", ids), loadCrmPeople(supabase)]);
  const n = new Map((names ?? []).map((c) => [c.id, c.name]));
  const p = new Map(people.map((x) => [x.id, x.name]));
  return rows.map((r) => ({ ...r, moved: (r.moved ?? {}) as Record<string, unknown>, keep: n.get(r.keep_id) ?? "—", merged: n.get(r.merged_id) ?? "—", by: r.merged_by ? (p.get(r.merged_by) ?? null) : null }));
}

/** Two clients side by side for the merge screen: their details and how much each has. */
export async function loadMergePair(supabase: Db, a: string, b: string) {
  const one = async (id: string) => {
    const [c, contacts, sites, tickets, notes] = await Promise.all([
      supabase.from("as_customers").select(`${ACCOUNT_COLS}, kind, phone, address, client_id`).eq("id", id).maybeSingle(),
      supabase.from("as_contacts").select("id", { count: "exact", head: true }).eq("customer_id", id),
      supabase.from("as_sites").select("id", { count: "exact", head: true }).eq("customer_id", id),
      supabase.from("as_tickets").select("id", { count: "exact", head: true }).eq("customer_id", id),
      supabase.from("crm_activities").select("id", { count: "exact", head: true }).eq("customer_id", id),
    ]);
    if (!c.data) return null;
    return { ...(c.data as CrmAccount & { kind: string; phone: string | null; address: string | null; client_id: string | null }), counts: { contacts: contacts.count ?? 0, sites: sites.count ?? 0, tickets: tickets.count ?? 0, notes: notes.count ?? 0 } };
  };
  const [x, y] = await Promise.all([one(a), one(b)]);
  return x && y ? [x, y] : null;
}
export type MergeSide = NonNullable<Awaited<ReturnType<typeof loadMergePair>>>[number];

export async function loadCategories(supabase: Db): Promise<Category[]> {
  const { data } = await supabase.from("crm_categories").select("id, name, position, owner_id, team_id, backup_id, approver_id, archived_at").order("position");
  return (data ?? []) as Category[];
}
