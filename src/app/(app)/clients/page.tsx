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
import { getModuleLevel } from "@/lib/modules";
import { createClient } from "@/lib/supabase/server";
import type { ClientCrm } from "@/lib/client-filters";
import { fullName } from "@/lib/utils";

/** The title matches the menu: Clients & sites with Aftersales or CRM, Project customers without. */
export async function generateMetadata(): Promise<Metadata> {
  const profile = await requireActiveProfile();
  return { title: (await getModuleLevel(profile, "aftersales")) || (await getModuleLevel(profile, "crm")) ? "Clients & sites" : "Project customers" };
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
  // Anyone with Aftersales (it was Aftersales → Customers & sites) or CRM (database update 0076);
  // without either, managers only (as before 0076).
  const profile = await requireActiveProfile();
  const [aftersales, crm] = await Promise.all([getModuleLevel(profile, "aftersales"), getModuleLevel(profile, "crm")]);
  if (aftersales || crm) return <AftersalesClients openNew={sp.new === "1"} aftersales={!!aftersales} crm={!!crm} />;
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

async function AftersalesClients({ openNew, aftersales, crm }: { openNew: boolean; aftersales: boolean; crm: boolean }) {
  // Checked by the caller: Aftersales or CRM. The database shows CRM-only users no tickets or visits.
  const supabase = await createClient();
  const today = maltaToday();
  const [lookups, projects, { data: open }] = await Promise.all([
    loadLookups(supabase),
    loadProjectOptions(supabase),
    aftersales ? supabase.from("as_tickets").select("customer_id").in("status", OPEN_STATUSES).not("customer_id", "is", null).limit(5000) : Promise.resolve({ data: [] as { customer_id: string | null }[] }),
  ]);
  const crmData = crm ? await loadClientCrm(supabase) : undefined;
  const bookings = aftersales ? ((await loadBookings(supabase, today, shift(today, 90), lookups)) ?? []) : [];
  const openCounts: Record<string, number> = {};
  for (const t of open ?? []) if (t.customer_id) openCounts[t.customer_id] = (openCounts[t.customer_id] ?? 0) + 1;
  // Projects per client (through its project record).
  const byClient: Record<string, number> = {};
  for (const p of projects) if (p.client_id) byClient[p.client_id] = (byClient[p.client_id] ?? 0) + 1;
  const projectCounts: Record<string, number> = {};
  for (const c of lookups.customers) if (c.client_id && byClient[c.client_id]) projectCounts[c.id] = byClient[c.client_id];
  return (
    <>
      <PageHeader
        title="Clients & sites"
        description={aftersales ? "Everyone you work for — their projects, sites (with warranty dates), contacts, open tickets and next visit." : "Everyone you work for — their projects, sites, contacts and timeline."}
      />
      <CustomersView lookups={lookups} projectCounts={projectCounts} openCounts={openCounts} nextVisits={nextVisitByClient(bookings, nowIso())} today={today} openNew={openNew} aftersales={aftersales} crm={crmData} />
    </>
  );
}

/** 24E: owners, each client's next open follow-up and possible duplicates (only what the database lets CRM users read). */
async function loadClientCrm(supabase: Awaited<ReturnType<typeof createClient>>): Promise<ClientCrm> {
  const [people, follow, dupes] = await Promise.all([
    supabase.from("profiles").select("id, first_name, last_name, email").eq("status", "active").limit(2000),
    supabase.from("crm_activities").select("customer_id, subject, due_at").eq("kind", "follow_up").is("done_at", null).order("due_at").limit(5000),
    supabase.rpc("crm_duplicate_candidates", { p_limit: 200 }),
  ]);
  const owners: ClientCrm["owners"] = {};
  for (const p of people.data ?? []) owners[p.id] = fullName(p);
  const next: ClientCrm["next"] = {};
  for (const f of (follow.data ?? []) as { customer_id: string; subject: string; due_at: string }[]) if (!next[f.customer_id]) next[f.customer_id] = { subject: f.subject, due_at: f.due_at };
  const duplicates: ClientCrm["duplicates"] = {};
  for (const d of (dupes.error ? [] : (dupes.data ?? [])) as { a: string; a_name: string; b: string; b_name: string; reasons: string[] }[]) {
    const reasons = (d.reasons ?? []).join(", ");
    duplicates[d.a] ??= { id: d.b, name: d.b_name, reasons };
    duplicates[d.b] ??= { id: d.a, name: d.a_name, reasons };
  }
  return { owners, next, duplicates };
}
