import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CustomerLogo } from "@/components/aftersales/customer-logo";
import { CustomerDetail } from "@/components/aftersales/customers-view";
import { hasRole } from "@/lib/auth/roles";
import { loadLookups, loadProjectOptions, loadTickets } from "@/lib/data/aftersales";
import { requireModule } from "@/lib/modules";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Client · Clients & sites" };
const maltaToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Malta" }).format(new Date());
const nowMs = () => Date.now();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function CustomerPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ new?: string }> }) {
  const { profile, level } = await requireModule("aftersales");
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!UUID.test(id)) notFound();
  const supabase = await createClient();
  const lookups = await loadLookups(supabase);
  const customer = lookups.customers.find((c) => c.id === id);
  if (!customer) notFound();
  const [tickets, projects] = await Promise.all([loadTickets(supabase, profile.id, { view: "all", customer: id }, lookups), loadProjectOptions(supabase)]);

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

  return (
    <CustomerDetail
      customer={customer}
      lookups={lookups}
      tickets={tickets ?? []}
      projects={projects}
      isManager={level === "manager"}
      canSell={hasRole(profile.role, "technician")}
      logo={logo}
      today={maltaToday()}
      nowMs={nowMs()}
      openNewTicket={sp.new === "1"}
    />
  );
}
