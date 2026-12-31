import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { VisitView } from "@/components/aftersales/visit-view";
import { DatabaseUpdateNotice } from "@/components/database-update-notice";
import { ticketRef } from "@/lib/aftersales";
import { hasRole } from "@/lib/auth/roles";
import { loadVisit } from "@/lib/data/visits";
import { requireModule } from "@/lib/modules";
import { createClient } from "@/lib/supabase/server";
import { fullName } from "@/lib/utils";

/** The tab says which ticket and visit: "OGT-1076 · Visit 2". */
export async function generateMetadata({ params }: { params: Promise<{ number: string; visitId: string }> }): Promise<Metadata> {
  const { number, visitId } = await params;
  if (!/^\d{1,9}$/.test(number) || !/^[0-9a-f-]{36}$/i.test(visitId)) return { title: "Visit" };
  const { data } = await (await createClient()).from("as_visits").select("number").eq("id", visitId).maybeSingle();
  return { title: `${ticketRef(Number(number))} · Visit${data?.number ? ` ${data.number}` : ""}` };
}
const nowMs = () => Date.now();

/** One job visit: timer, work done, materials, photos, signatures. */
export default async function VisitPage({ params }: { params: Promise<{ number: string; visitId: string }> }) {
  const { number, visitId } = await params;
  if (!/^\d{1,9}$/.test(number) || !/^[0-9a-f-]{36}$/i.test(visitId)) notFound();
  const { profile, level } = await requireModule("aftersales");
  const supabase = await createClient();
  const { data: t, error } = await supabase.from("as_tickets").select("id, number, subject, customer_id").eq("number", Number(number)).maybeSingle();
  if (!t) notFound();
  const now = nowMs();
  const visit = await loadVisit(supabase, visitId, now);
  if (!visit) {
    const { error: e2 } = await supabase.from("as_visits").select("id").limit(1);
    if (error || (e2 && /does not exist|schema cache/.test(e2.message))) return <DatabaseUpdateNotice isAdmin={profile.role === "admin"} />;
    notFound();
  }
  if (visit.ticket_id !== t.id) notFound();
  const customer = t.customer_id ? (await supabase.from("as_customers").select("name").eq("id", t.customer_id).maybeSingle()).data?.name ?? null : null;
  return (
    <div className="mx-auto max-w-2xl">
      <VisitView
        visit={visit}
        ticket={{ id: t.id, number: t.number, ref: ticketRef(t.number), subject: t.subject, customer }}
        meId={profile.id}
        meName={fullName(profile)}
        canWork={hasRole(profile.role, "technician")}
        isManager={level === "manager"}
        nowMs={now}
      />
    </div>
  );
}
