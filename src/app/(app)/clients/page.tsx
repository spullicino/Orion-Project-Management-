import { Combine } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { ClientsManager } from "@/components/clients/clients-manager";
import { PageHeader } from "@/components/layout/page-header";
import { hasRole } from "@/lib/auth/roles";
import { requireRole } from "@/lib/auth/session";
import { listClients } from "@/lib/data/projects";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Clients" };

export default async function ClientsPage() {
  const me = await requireRole("manager");
  const clients = await listClients();
  const paths = clients.map((c) => c.logo_path).filter((p): p is string => !!p);
  const logos: Record<string, string> = {};
  if (paths.length) {
    const { data } = await (await createClient()).storage.from("branding").createSignedUrls(paths, 3600);
    data?.forEach((d) => d.path && d.signedUrl && (logos[d.path] = d.signedUrl));
  }
  // Admins: how many clients still need combining with Aftersales customers (database update 0069).
  let toCheck: number | null = null;
  if (hasRole(me.role, "admin")) {
    const { data, error } = await (await createClient()).from("as_customers").select("client_id").not("client_id", "is", null);
    if (!error) {
      const linked = new Map<string, number>();
      data.forEach((r) => r.client_id && linked.set(r.client_id, (linked.get(r.client_id) ?? 0) + 1));
      toCheck = clients.filter((c) => linked.get(c.id) !== 1).length;
    }
  }
  return (
    <>
      <PageHeader
        title="Clients"
        description="Companies you run projects for. Their logo appears on Gantt exports and client links."
        actions={
          toCheck !== null && clients.length > 0 ? (
            <Button asChild variant="outline">
              <Link href="/clients/combine">
                <Combine aria-hidden /> Combine with Aftersales{toCheck ? ` · ${toCheck} to check` : " ✓"}
              </Link>
            </Button>
          ) : undefined
        }
      />
      <div className="max-w-3xl">
        <ClientsManager clients={clients} logos={logos} canDelete={hasRole(me.role, "admin")} />
      </div>
    </>
  );
}
