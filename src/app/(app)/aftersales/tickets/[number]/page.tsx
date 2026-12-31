import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BookingsSection } from "@/components/aftersales/bookings-section";
import { TicketView } from "@/components/aftersales/ticket-view";
import { VisitsSection } from "@/components/aftersales/visits-section";
import { ticketRef } from "@/lib/aftersales";
import { hasRole } from "@/lib/auth/roles";
import { loadLookups, loadMailOptions, loadProjectOptions, loadTicket } from "@/lib/data/aftersales";
import { customerEmail, loadBookingsFor } from "@/lib/data/schedule";
import { loadVisits } from "@/lib/data/visits";
import { VISIT_MEANS } from "@/lib/aftersales-model";
import { requireModule } from "@/lib/modules";
import { createClient } from "@/lib/supabase/server";

export async function generateMetadata({ params }: { params: Promise<{ number: string }> }): Promise<Metadata> {
  const { number } = await params;
  return { title: /^\d+$/.test(number) ? ticketRef(Number(number)) : "Ticket" };
}

const nowMs = () => Date.now();
const maltaToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Malta" }).format(new Date());

export default async function TicketPage({ params }: { params: Promise<{ number: string }> }) {
  const { profile, level } = await requireModule("aftersales");
  const { number } = await params;
  if (!/^\d{1,9}$/.test(number)) notFound();
  const supabase = await createClient();
  const [ticket, lookups, mail] = await Promise.all([loadTicket(supabase, Number(number)), loadLookups(supabase), loadMailOptions(supabase)]);
  if (!ticket) notFound();
  const now = nowMs();
  const [visits, bookings, { data: plan }] = await Promise.all([
    loadVisits(supabase, ticket.id, now),
    loadBookingsFor(supabase, { ticketId: ticket.id }, lookups),
    // The asset: the maintenance plan (equipment) this ticket is the job for — none before update 0056.
    supabase.from("as_maint_plans").select("id, title").eq("open_ticket_id", ticket.id).limit(1).maybeSingle(),
  ]);
  const canWork = hasRole(profile.role, "technician");
  // The site's original project: drawings, photos and what was installed (database update 0070).
  const siteProjectId = lookups.sites.find((s) => s.id === ticket.site_id)?.project_id ?? null;
  const siteProject = siteProjectId ? ((await loadProjectOptions(supabase)).find((p) => p.id === siteProjectId) ?? { id: siteProjectId, name: "Open the project", code: null, client_id: null, status: "" }) : null;
  const where = [lookups.customers.find((c) => c.id === ticket.customer_id)?.name, lookups.sites.find((s) => s.id === ticket.site_id)?.name].filter(Boolean).join(" · ");
  return (
    <TicketView
      ticket={ticket}
      lookups={lookups}
      meId={profile.id}
      isManager={level === "manager"}
      today={maltaToday()}
      mailbox={mail.mailbox}
      closingEmail={mail.closingEmail}
      nowMs={now}
      siteProject={siteProject}
      visitCount={visits.length + bookings.length}
      asset={plan ? { id: plan.id, title: plan.title } : null}
      canSchedule={canWork}
      visits={
        <div className="grid gap-3 rounded-xl border bg-card p-3" data-ticket-visits>
          <div>
            <h2 className="font-semibold">Visits</h2>
            <p className="text-sm text-muted-foreground">{VISIT_MEANS}</p>
          </div>
          <BookingsSection
            primary
            embedded
            inHeader={canWork && ticket.status !== "closed" && ticket.status !== "resolved"}
            target={{
              key: `t:${ticket.id}`,
              ticket_id: ticket.id,
              plan_id: null,
              label: `${ticketRef(ticket.number)} · ${ticket.subject}`,
              sub: where,
              customer_email: customerEmail(lookups, ticket.customer_id, ticket.contact_id),
              assigned_to: ticket.assigned_to,
              kind: "ticket",
            }}
            bookings={bookings}
            people={lookups.people}
            canWork={canWork}
            today={maltaToday()}
          />
          <VisitsSection ticketId={ticket.id} ticketNumber={ticket.number} visits={visits} canWork={canWork} embedded />
        </div>
      }
    />
  );
}
