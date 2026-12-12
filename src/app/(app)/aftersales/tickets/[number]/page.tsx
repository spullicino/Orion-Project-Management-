import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TicketView } from "@/components/aftersales/ticket-view";
import { VisitsSection } from "@/components/aftersales/visits-section";
import { ticketRef } from "@/lib/aftersales";
import { hasRole } from "@/lib/auth/roles";
import { loadLookups, loadMailOptions, loadTicket } from "@/lib/data/aftersales";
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
  const visits = await loadVisits(supabase, ticket.id, now);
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
      visits={<VisitsSection ticketId={ticket.id} ticketNumber={ticket.number} visits={visits} canWork={hasRole(profile.role, "technician")} />}
    />
  );
}
