import "server-only";
import { cache } from "react";
import { loadCategories, loadCrmPeople, type Person } from "@/lib/data/crm";
import type { Opportunity, Pricing } from "@/lib/opportunities";
import { createClient } from "@/lib/supabase/server";

type Db = Awaited<ReturnType<typeof createClient>>;
type Named = { id: string; name: string };

export const OPP_COLS =
  "id, number, title, stage, category_id, source, customer_id, site_id, contact_id, prospect_name, prospect_contact, prospect_phone, prospect_email, owner_id, team_id, probability, expected_close, next_action, next_action_at, published_estimate, outcome_reason, outcome_note, closed_at, notes, project_id, ticket_id, converted_at, created_by, created_at, updated_at";
const PRICE_COLS = "opportunity_id, value, cost, margin, discount_pct, approval, approval_note, approved_by, approved_at";

/** Is database update 0077 (opportunities) in? Until it is, the Pipeline page says so and nothing else changes. */
export const pipelineReady = cache(async (): Promise<boolean> => {
  const supabase = await createClient();
  // A plain GET (a HEAD to a missing table reads as success in supabase-js).
  const { error } = await supabase.from("crm_opportunities").select("id").limit(1);
  return !error;
});

export type PipelineRights = { crm: boolean; add: boolean; admin: boolean; export: boolean; pricing: boolean };
export type PipelineData = {
  opportunities: Opportunity[];
  /** Only the rows this person's pricing grants let the database return. */
  pricing: Record<string, Pricing>;
  customers: Named[];
  customerNames: Record<string, string>;
  categories: (Named & { owner_id?: string | null })[];
  teams: Named[];
  people: Person[];
  rights: PipelineRights;
};

export async function loadPipeline(supabase: Db): Promise<PipelineData> {
  const [opps, prices, customers, categories, teams, people, rights] = await Promise.all([
    supabase.from("crm_opportunities").select(OPP_COLS).order("updated_at", { ascending: false }).limit(2000),
    supabase.from("crm_opportunity_pricing").select(PRICE_COLS).limit(2000),
    supabase.from("as_customers").select("id, name").is("merged_into_id", null).order("name").limit(5000),
    loadCategories(supabase),
    supabase.from("access_teams").select("id, name").is("archived_at", null).order("name"),
    loadCrmPeople(supabase),
    supabase.rpc("crm_pipeline_rights"),
  ]);
  if (opps.error) throw new Error(opps.error.message);
  const opportunities = (opps.data ?? []) as Opportunity[];
  const pricing: Record<string, Pricing> = {};
  for (const p of (prices.data ?? []) as Pricing[]) pricing[p.opportunity_id] = p;
  const customerNames: Record<string, string> = {};
  for (const c of (customers.data ?? []) as Named[]) customerNames[c.id] = c.name;
  // A client merged away since: still show its name.
  const missing = [...new Set(opportunities.map((o) => o.customer_id).filter((id): id is string => !!id && !customerNames[id]))];
  if (missing.length) {
    const { data } = await supabase.from("as_customers").select("id, name").in("id", missing);
    for (const c of (data ?? []) as Named[]) customerNames[c.id] = c.name;
  }
  return {
    opportunities,
    pricing,
    customers: (customers.data ?? []) as Named[],
    customerNames,
    categories: categories.filter((c) => !c.archived_at).map((c) => ({ id: c.id, name: c.name, owner_id: c.owner_id })),
    teams: (teams.data ?? []) as Named[],
    people,
    rights: (rights.data as PipelineRights | null) ?? { crm: true, add: false, admin: false, export: false, pricing: false },
  };
}

export type OpportunityRights = { edit: boolean; pricing_view: boolean; pricing_edit: boolean; approve: boolean; export: boolean };
export type OppEvent = { id: string; kind: string; from_stage: string | null; to_stage: string | null; note: string | null; detail: Record<string, unknown>; created_by: string | null; created_at: string };

/** One opportunity with what this person may see and do (null: it doesn't exist or they can't see it). */
export async function loadOpportunity(supabase: Db, id: string) {
  const { data: o } = await supabase.from("crm_opportunities").select(OPP_COLS).eq("id", id).maybeSingle();
  if (!o) return null;
  const opp = o as Opportunity;
  const [price, rights, events, customers, sites, contacts, categories, teams, people, project, ticket] = await Promise.all([
    supabase.from("crm_opportunity_pricing").select(PRICE_COLS).eq("opportunity_id", id).maybeSingle(),
    supabase.rpc("crm_opportunity_rights", { p_ids: [id] }),
    supabase.from("crm_opportunity_events").select("id, kind, from_stage, to_stage, note, detail, created_by, created_at").eq("opportunity_id", id).order("created_at", { ascending: false }).limit(200),
    supabase.from("as_customers").select("id, name, merged_into_id").order("name").limit(5000),
    opp.customer_id ? supabase.from("as_sites").select("id, name, address").eq("customer_id", opp.customer_id).order("name") : Promise.resolve({ data: [] }),
    opp.customer_id ? supabase.from("as_contacts").select("id, name, email, phone").eq("customer_id", opp.customer_id).order("name") : Promise.resolve({ data: [] }),
    loadCategories(supabase),
    supabase.from("access_teams").select("id, name").is("archived_at", null).order("name"),
    loadCrmPeople(supabase),
    opp.project_id ? supabase.from("projects").select("id, name, code").eq("id", opp.project_id).maybeSingle() : Promise.resolve({ data: null }),
    opp.ticket_id ? supabase.from("as_tickets").select("id, number, subject").eq("id", opp.ticket_id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const r = ((rights.data ?? []) as (OpportunityRights & { id: string })[])[0];
  const allCustomers = (customers.data ?? []) as (Named & { merged_into_id: string | null })[];
  return {
    opp,
    pricing: (price.data as Pricing | null) ?? null,
    rights: r ? { edit: r.edit, pricing_view: r.pricing_view, pricing_edit: r.pricing_edit, approve: r.approve, export: r.export } : { edit: false, pricing_view: false, pricing_edit: false, approve: false, export: false },
    events: (events.data ?? []) as OppEvent[],
    customers: allCustomers.filter((c) => !c.merged_into_id).map((c) => ({ id: c.id, name: c.name })),
    customerName: opp.customer_id ? (allCustomers.find((c) => c.id === opp.customer_id)?.name ?? null) : null,
    sites: (sites.data ?? []) as { id: string; name: string; address: string | null }[],
    contacts: (contacts.data ?? []) as { id: string; name: string | null; email: string | null; phone: string | null }[],
    categories: categories.map((c) => ({ id: c.id, name: c.name, archived: !!c.archived_at })),
    teams: (teams.data ?? []) as Named[],
    people,
    project: (project.data as { id: string; name: string; code: string | null } | null) ?? null,
    ticket: (ticket.data as { id: string; number: number; subject: string } | null) ?? null,
  };
}
export type OpportunityData = NonNullable<Awaited<ReturnType<typeof loadOpportunity>>>;

/** Sites and contacts of one client (the form's pickers after choosing a client). */
export async function loadClientPickers(supabase: Db, customerId: string) {
  const [sites, contacts] = await Promise.all([
    supabase.from("as_sites").select("id, name").eq("customer_id", customerId).order("name"),
    supabase.from("as_contacts").select("id, name, email").eq("customer_id", customerId).order("name"),
  ]);
  return {
    sites: (sites.data ?? []) as Named[],
    contacts: ((contacts.data ?? []) as { id: string; name: string | null; email: string | null }[]).map((k) => ({ id: k.id, name: k.name || k.email || "—" })),
  };
}
