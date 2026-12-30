import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ClientsManager } from "@/components/clients/clients-manager";
import { PageHeader } from "@/components/layout/page-header";
import { hasRole } from "@/lib/auth/roles";
import { requireRole } from "@/lib/auth/session";
import { listClients } from "@/lib/data/projects";
import { getModuleLevel } from "@/lib/modules";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Project customers" };

/**
 * One customer list (database update 0070): Aftersales users manage it in
 * Aftersales → Customers & sites. Managers without Aftersales see the
 * customers of projects here (names and logos only).
 */
export default async function ClientsPage() {
  const me = await requireRole("manager");
  if (await getModuleLevel(me, "aftersales")) redirect("/aftersales/customers");
  const clients = await listClients();
  const paths = clients.map((c) => c.logo_path).filter((p): p is string => !!p);
  const logos: Record<string, string> = {};
  if (paths.length) {
    const { data } = await (await createClient()).storage.from("branding").createSignedUrls(paths, 3600);
    data?.forEach((d) => d.path && d.signedUrl && (logos[d.path] = d.signedUrl));
  }
  return (
    <>
      <PageHeader title="Project customers" description="Customers of your projects. Their logo appears on Gantt exports and client links. Their contacts and sites are kept in Aftersales." />
      <div className="max-w-3xl">
        <ClientsManager clients={clients} logos={logos} canDelete={hasRole(me.role, "admin")} />
      </div>
    </>
  );
}
