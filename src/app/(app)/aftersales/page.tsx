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

const EMPTY: Record<TicketView, string> = {
  open: "No open tickets. 🎉",
  new: "No new tickets — everything has been picked up.",
  mine: "Nothing assigned to you right now.",
  unassigned: "Every open ticket has someone on it.",
  today: "Nothing booked or due today.",
  unscheduled: "Every ticket someone has is booked in. 👍",
  due_soon: "Nothing due in the next few hours.",
  waiting: "No tickets are waiting for a customer.",
  overdue: "Nothing overdue. 👍",
  done: "No resolved or closed tickets yet.",
  all: "No tickets yet. Tap New ticket to open one.",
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
