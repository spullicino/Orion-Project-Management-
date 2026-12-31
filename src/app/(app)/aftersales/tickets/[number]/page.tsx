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
  const [visits, bookings] = await Promise.all([loadVisits(supabase, ticket.id, now), loadBookingsFor(supabase, { ticketId: ticket.id }, lookups)]);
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
      visits={
        <>
          <BookingsSection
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
          <VisitsSection ticketId={ticket.id} ticketNumber={ticket.number} visits={visits} canWork={canWork} />
        </>
      }
    />
  );
}
