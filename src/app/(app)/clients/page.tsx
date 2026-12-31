import type { Metadata } from "next";
import { CustomersView } from "@/components/aftersales/customers-view";
import { ClientsManager } from "@/components/clients/clients-manager";
import { PageHeader } from "@/components/layout/page-header";
import { OPEN_STATUSES } from "@/lib/aftersales";
import { nextVisitByClient } from "@/lib/aftersales-model";
import { hasRole } from "@/lib/auth/roles";
import { requireActiveProfile, requireRole } from "@/lib/auth/session";
import { loadLookups, loadProjectOptions } from "@/lib/data/aftersales";
import { listClients } from "@/lib/data/projects";
import { loadBookings } from "@/lib/data/schedule";
import { getModuleLevel, requireModule } from "@/lib/modules";
import { createClient } from "@/lib/supabase/server";

/** The title matches the menu: Clients & sites with Aftersales, Project customers without. */
export async function generateMetadata(): Promise<Metadata> {
  const profile = await requireActiveProfile();
  return { title: (await getModuleLevel(profile, "aftersales")) ? "Clients & sites" : "Project customers" };
}
const maltaToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Malta" }).format(new Date());
const shift = (day: string, n: number) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const nowIso = () => new Date().toISOString();

/**
 * Clients & sites — the one client list (database update 0070). People with Aftersales: every client
 * with its projects, sites, contacts, open tickets and next visit (client pages: /clients/<id>; the old
 * /aftersales/customers links redirect here). Managers without Aftersales: the customers of projects
 * (names and logos only).
 */
export default async function ClientsPage({ searchParams }: { searchParams: Promise<{ new?: string }> }) {
  const sp = await searchParams;
  // Anyone with Aftersales (it was Aftersales → Customers & sites); without it, managers only (as before).
  const profile = await requireActiveProfile();
  if (await getModuleLevel(profile, "aftersales")) return <AftersalesClients openNew={sp.new === "1"} />;
  const me = await requireRole("manager");
  const clients = await listClients();
  const paths = clients.map((c) => c.logo_path).filter((p): p is string => !!p);
  const logos: Record<string, string> = {};
  if (paths.length) {
    const { data } = await (await createClient()).storage.from("branding").createSignedUrls(paths, 3600);
    data?.forEach((d) => d.path && d.signedUrl && (logos[d.path] = d.signedUrl));
  }
  return (
    <>
      <PageHeader title="Project customers" description="Customers of your projects. Their logo appears on Gantt exports and client links. Their contacts and sites are kept in Clients & sites (with Aftersales)." />
      <div className="max-w-3xl">
        <ClientsManager clients={clients} logos={logos} canDelete={hasRole(me.role, "admin")} />
      </div>
    </>
  );
}

async function AftersalesClients({ openNew }: { openNew: boolean }) {
  await requireModule("aftersales");
  const supabase = await createClient();
  const today = maltaToday();
  const [lookups, projects, { data: open }] = await Promise.all([
    loadLookups(supabase),
    loadProjectOptions(supabase),
    supabase.from("as_tickets").select("customer_id").in("status", OPEN_STATUSES).not("customer_id", "is", null).limit(5000),
  ]);
  const bookings = (await loadBookings(supabase, today, shift(today, 90), lookups)) ?? [];
  const openCounts: Record<string, number> = {};
  for (const t of open ?? []) if (t.customer_id) openCounts[t.customer_id] = (openCounts[t.customer_id] ?? 0) + 1;
  // Projects per client (through its project record).
  const byClient: Record<string, number> = {};
  for (const p of projects) if (p.client_id) byClient[p.client_id] = (byClient[p.client_id] ?? 0) + 1;
  const projectCounts: Record<string, number> = {};
  for (const c of lookups.customers) if (c.client_id && byClient[c.client_id]) projectCounts[c.id] = byClient[c.client_id];
  return (
    <>
      <PageHeader title="Clients & sites" description="Everyone you work for — their projects, sites (with warranty dates), contacts, open tickets and next visit." />
      <CustomersView lookups={lookups} projectCounts={projectCounts} openCounts={openCounts} nextVisits={nextVisitByClient(bookings, nowIso())} today={today} openNew={openNew} />
    </>
  );
}
