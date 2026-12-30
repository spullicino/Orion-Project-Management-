import type { Metadata } from "next";
import { CustomersView } from "@/components/aftersales/customers-view";
import { PageHeader } from "@/components/layout/page-header";
import { OPEN_STATUSES } from "@/lib/aftersales";
import { loadLookups, loadProjectOptions } from "@/lib/data/aftersales";
import { requireModule } from "@/lib/modules";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Customers · Aftersales" };
const maltaToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Malta" }).format(new Date());

export default async function CustomersPage({ searchParams }: { searchParams: Promise<{ new?: string }> }) {
  await requireModule("aftersales");
  const sp = await searchParams;
  const supabase = await createClient();
  const [lookups, projects, { data: open }] = await Promise.all([
    loadLookups(supabase),
    loadProjectOptions(supabase),
    supabase.from("as_tickets").select("customer_id").in("status", OPEN_STATUSES).not("customer_id", "is", null).limit(5000),
  ]);
  const openCounts: Record<string, number> = {};
  for (const t of open ?? []) if (t.customer_id) openCounts[t.customer_id] = (openCounts[t.customer_id] ?? 0) + 1;
  // Projects per customer (through its project record).
  const byClient: Record<string, number> = {};
  for (const p of projects) if (p.client_id) byClient[p.client_id] = (byClient[p.client_id] ?? 0) + 1;
  const projectCounts: Record<string, number> = {};
  for (const c of lookups.customers) if (c.client_id && byClient[c.client_id]) projectCounts[c.id] = byClient[c.client_id];
  return (
    <>
      <PageHeader title="Customers & sites" description="Everyone you work for — their projects, contacts, and sites with warranty dates." />
      <CustomersView lookups={lookups} projectCounts={projectCounts} openCounts={openCounts} today={maltaToday()} openNew={sp.new === "1"} />
    </>
  );
}
