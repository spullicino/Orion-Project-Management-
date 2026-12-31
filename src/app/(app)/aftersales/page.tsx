import type { Metadata } from "next";
import { NewTicketButton } from "@/components/aftersales/new-ticket-dialog";
import { TicketsBrowser } from "@/components/aftersales/tickets-browser";
import { DatabaseUpdateNotice } from "@/components/database-update-notice";
import { PageHeader } from "@/components/layout/page-header";
import { TICKET_VIEWS, type TicketView } from "@/lib/aftersales";
import { countTicketViews, loadLookups, loadTickets } from "@/lib/data/aftersales";
import { pick, TICKET_SORTS } from "@/lib/list-views";
import { requireModule } from "@/lib/modules";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Aftersales" };
const nowMs = () => Date.now();

/** What's empty, and why (the browser adds what to do next). */
const EMPTY: Record<TicketView, { title: string; why: string }> = {
  open: { title: "No open tickets 🎉", why: "Every ticket is resolved or closed. A new one appears here as soon as a client reports something." },
  new: { title: "No new tickets", why: "Everything has been picked up by someone." },
  mine: { title: "Nothing assigned to you right now", why: "Tickets given to you show here. Unassigned ones are waiting for someone to take them." },
  unassigned: { title: "Every open ticket has someone on it", why: "New tickets nobody has taken yet show here." },
  today: { title: "Nothing booked or due today", why: "Visits booked for today and tickets due today show here." },
  unscheduled: { title: "Every ticket someone has is booked in 👍", why: "Assigned tickets without a visit show here." },
  due_soon: { title: "Nothing due in the next few hours", why: "Tickets close to their reply or fix time show here." },
  waiting: { title: "No tickets waiting for a client", why: "Tickets set to Waiting for customer show here." },
  overdue: { title: "Nothing overdue 👍", why: "Tickets past their reply or fix time show here." },
  done: { title: "No resolved or closed tickets yet", why: "Tickets move here once they're resolved or closed." },
  all: { title: "No tickets yet", why: "Aftersales tickets are requests from clients — a fault, a service, a question." },
};
/** The tabs that always show a number (the extras are opened from Today and show their list's length). */
const COUNTED = TICKET_VIEWS.filter((v) => !v.extra).map((v) => v.value);

export default async function TicketsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { profile } = await requireModule("aftersales");
  const sp = await searchParams;
  const view = (TICKET_VIEWS.some((v) => v.value === sp.view) ? sp.view : "open") as TicketView;
  const sort = pick(TICKET_SORTS, sp.sort, "updated");
  const supabase = await createClient();
  const lookups = await loadLookups(supabase);
  const now = nowMs();
  const filters = { q: sp.q, category: sp.category, priority: sp.priority, customer: sp.customer, who: sp.who };
  const [tickets, counts] = await Promise.all([loadTickets(supabase, profile.id, { view, sort, ...filters }, lookups, now), countTicketViews(supabase, profile.id, filters, lookups, COUNTED, now)]);
  if (!tickets) {
    return (
      <>
        <PageHeader title="Aftersales" />
        <DatabaseUpdateNotice isAdmin={profile.role === "admin"} />
      </>
    );
  }
  // An extra view's number is its list (they aren't counted separately).
  if (!COUNTED.includes(view)) counts[view] = tickets.length;
  return (
    <>
      <PageHeader title="Tickets" description="Aftersales requests from customers." actions={<NewTicketButton lookups={lookups} openOnLoad={sp.new === "1"} />} />
      <TicketsBrowser tickets={tickets} view={view} counts={counts} lookups={lookups} meId={profile.id} nowMs={now} empty={EMPTY[view]} />
    </>
  );
}
