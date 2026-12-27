import type { Metadata } from "next";
import { CombineView, type CombineCustomer } from "@/components/clients/combine-view";
import { PageHeader } from "@/components/layout/page-header";
import { requireRole } from "@/lib/auth/session";
import { listClients } from "@/lib/data/projects";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Combine with Aftersales customers" };

export default async function CombinePage() {
  await requireRole("admin");
  const supabase = await createClient();
  const [clients, { data: customers }, { data: sites }, { data: tickets }, { data: plans }] = await Promise.all([
    listClients(),
    supabase.from("as_customers").select("id, name, kind, phone, client_id").order("name"),
    supabase.from("as_sites").select("customer_id").limit(20000),
    supabase.from("as_tickets").select("customer_id").not("customer_id", "is", null).limit(50000),
    supabase.from("as_maint_plans").select("customer_id").limit(20000),
  ]);
  const count = (rows: { customer_id: string | null }[] | null) => {
    const m = new Map<string, number>();
    rows?.forEach((r) => r.customer_id && m.set(r.customer_id, (m.get(r.customer_id) ?? 0) + 1));
    return m;
  };
  const s = count(sites);
  const t = count(tickets);
  const p = count(plans);
  const list: CombineCustomer[] = (customers ?? []).map((c) => ({ ...c, sites: s.get(c.id) ?? 0, tickets: t.get(c.id) ?? 0, plans: p.get(c.id) ?? 0 }));
  return (
    <>
      <PageHeader
        title="Combine with Aftersales"
        description="One customer list, step 1: say which Aftersales customer each project client is — or make a new one. Nothing is deleted, and both lists keep working."
      />
      <div className="max-w-3xl">
        <CombineView clients={clients} customers={list} />
      </div>
    </>
  );
}
