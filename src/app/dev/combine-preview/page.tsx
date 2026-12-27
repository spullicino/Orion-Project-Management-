import { notFound } from "next/navigation";
import { CombineView, type CombineCustomer } from "@/components/clients/combine-view";
import { PageHeader } from "@/components/layout/page-header";
import type { Client } from "@/types/board";

/** Development-only: the Combine with Aftersales screen with sample data (no database). */
export default function CombinePreview() {
  if (process.env.NODE_ENV !== "development") notFound();
  const cl = (id: string, name: string, contact_name: string | null, contact_email: string | null): Client => ({ id, name, contact_name, contact_email, contact_phone: null, notes: null, logo_path: null });
  const clients = [
    cl("c1", "Solair Developments Ltd", "Joe Abela", "joe@solair.example"),
    cl("c2", "Mater Dei Hospital", null, null),
    cl("c3", "Hotel Phoenicia", "Front office", "office@phoenicia.example"),
    cl("c4", "Borg Villa – Mellieha", "Mark Borg", null),
  ];
  const cu = (id: string, name: string, extra: Partial<CombineCustomer> = {}): CombineCustomer => ({ id, name, kind: "company", phone: null, client_id: null, sites: 0, tickets: 0, plans: 0, ...extra });
  const customers = [
    cu("a1", "Solair Developments", { sites: 2, tickets: 3 }),
    cu("a2", "Solair Owners Association", { sites: 1, tickets: 12, plans: 1 }),
    cu("a3", "Mater Dei Hospital", { client_id: "c2", sites: 4, tickets: 40, plans: 3 }),
    cu("a4", "Mark Borg", { kind: "person", sites: 1, tickets: 2 }),
  ];
  return (
    <main className="mx-auto max-w-3xl px-4 py-6">
      <PageHeader title="Combine with Aftersales" description="One customer list, step 1: say which Aftersales customer each project client is — or make a new one. Nothing is deleted, and both lists keep working." />
      <CombineView clients={clients} customers={customers} />
    </main>
  );
}
