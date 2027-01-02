import type { Metadata } from "next";
import { loadQuotes, quotesReady } from "@/lib/data/quotes";
import { notFound, redirect } from "next/navigation";
import { CustomerLogo } from "@/components/aftersales/customer-logo";
import { ClientPage, type CrmView } from "@/components/crm/client-page";
import { hasRole } from "@/lib/auth/roles";
import { requireActiveProfile } from "@/lib/auth/session";
import { ACTIVITY_KINDS, type ActivityKind } from "@/lib/crm";
import { loadLookups, loadProjectOptions, loadTickets } from "@/lib/data/aftersales";
import { loadClient360, loadCrmPeople } from "@/lib/data/crm";
import { pipelineReady } from "@/lib/data/opportunities";
import { getModuleLevel } from "@/lib/modules";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Client · Clients & sites" };
const maltaToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Malta" }).format(new Date());
const nowMs = () => Date.now();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * One client (Client 360). Aftersales users: sites, contacts, projects, portal and tickets, as before.
 * CRM users (database update 0076) — with or without Aftersales — also get the account details, the
 * next action and the timeline; without Aftersales they don't see tickets (the database hides them too).
 */
export default async function CustomerPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ new?: string; log?: string }> }) {
  const profile = await requireActiveProfile();
  const [aftersales, crmLevel] = await Promise.all([getModuleLevel(profile, "aftersales"), getModuleLevel(profile, "crm")]);
  if (!aftersales && !crmLevel) redirect("/home?denied=1");
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!UUID.test(id)) notFound();
  const supabase = await createClient();
  const lookups = await loadLookups(supabase);
  const customer = lookups.customers.find((c) => c.id === id);
  if (!customer) {
    // A merged client: its links go to the client it was merged into.
    if (crmLevel) {
      const { data } = await supabase.from("as_customers").select("merged_into_id").eq("id", id).maybeSingle();
      if (data?.merged_into_id) redirect(`/clients/${data.merged_into_id}`);
    }
    notFound();
  }
  const [tickets, projects, c360, people] = await Promise.all([
    aftersales ? loadTickets(supabase, profile.id, { view: "all", customer: id }, lookups) : Promise.resolve([]),
    loadProjectOptions(supabase),
    crmLevel ? loadClient360(supabase, id) : Promise.resolve(null),
    crmLevel ? loadCrmPeople(supabase) : Promise.resolve([]),
  ]);

  // Managers: the logo shown on its projects' client links and exports.
  let logo: React.ReactNode = null;
  if (hasRole(profile.role, "manager")) {
    let src: string | null = null;
    if (customer.client_id) {
      const { data: client } = await supabase.from("clients").select("logo_path").eq("id", customer.client_id).maybeSingle();
      if (client?.logo_path) src = (await supabase.storage.from("branding").createSignedUrl(client.logo_path, 3600)).data?.signedUrl ?? null;
    }
    logo = <CustomerLogo customerId={customer.id} clientId={customer.client_id ?? null} name={customer.name} src={src} />;
  }

  const crm: CrmView | null =
    crmLevel && c360?.account
      ? {
          level: crmLevel,
          me: profile.id,
          account: { ...c360.account, tags: c360.account.tags ?? [] },
          parent: c360.parent,
          children: c360.children,
          contacts: c360.contacts,
          siteContacts: c360.siteContacts,
          timeline: c360.timeline,
          openFollowUps: c360.openFollowUps,
          people,
          openLog: ACTIVITY_KINDS.some((k) => k.value === sp.log) ? (sp.log as ActivityKind) : null,
          pipeline: await pipelineReady(),
          quotes: (await quotesReady()) ? await loadQuotes(supabase, { customer: id, limit: 50 }) : null,
          ...(await loadClientExtras(supabase, id)),
        }
      : null;

  return (
    <ClientPage
      customer={customer}
      lookups={lookups}
      tickets={tickets ?? []}
      projects={projects}
      isManager={aftersales === "manager" || crmLevel === "manager"}
      canSell={!!aftersales && hasRole(profile.role, "technician")}
      logo={logo}
      today={maltaToday()}
      nowMs={nowMs()}
      openNewTicket={!!aftersales && sp.new === "1"}
      aftersales={!!aftersales}
      crm={crm}
    />
  );
}

/** 24E: this client's opportunities (the ones the database lets this person see) and possible duplicates. */
async function loadClientExtras(supabase: Awaited<ReturnType<typeof createClient>>, id: string): Promise<Pick<CrmView, "opportunities" | "duplicates">> {
  const [opps, dupes] = await Promise.all([
    supabase.from("crm_opportunities").select("id, number, title, stage, next_action, next_action_at").eq("customer_id", id).order("updated_at", { ascending: false }).limit(20),
    supabase.rpc("crm_duplicate_candidates", { p_limit: 200 }),
  ]);
  const duplicates = ((dupes.error ? [] : (dupes.data ?? [])) as { a: string; a_name: string; b: string; b_name: string; reasons: string[] }[])
    .filter((d) => d.a === id || d.b === id)
    .map((d) => (d.a === id ? { id: d.b, name: d.b_name, reasons: (d.reasons ?? []).join(", ") } : { id: d.a, name: d.a_name, reasons: (d.reasons ?? []).join(", ") }));
  return { opportunities: opps.error ? [] : ((opps.data ?? []) as NonNullable<CrmView["opportunities"]>), duplicates };
}
