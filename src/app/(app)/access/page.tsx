import type { Metadata } from "next";
import { MyAccessRequests } from "@/components/access/my-requests";
import { DatabaseUpdateNotice } from "@/components/database-update-notice";
import { PageHeader } from "@/components/layout/page-header";
import { hasRole } from "@/lib/auth/roles";
import { requireRole } from "@/lib/auth/session";
import { loadMyAccessRequests } from "@/lib/data/access";

export const metadata: Metadata = { title: "Access requests" };

/** Managers: ask an administrator for tender access for someone, and see what happened to each request. */
export default async function AccessRequestsPage() {
  const me = await requireRole("manager");
  const res = await loadMyAccessRequests(me.id);
  return (
    <>
      <PageHeader
        title="Access requests"
        description={
          hasRole(me.role, "admin")
            ? "As an administrator you give access directly in Admin → Access rights."
            : "Ask for tender or pricing access for a person or a team. Only an administrator can give it — you'll get a notification when they decide."
        }
      />
      {!res.ok ? <DatabaseUpdateNotice isAdmin={hasRole(me.role, "admin")} /> : <MyAccessRequests {...res.data} />}
    </>
  );
}
