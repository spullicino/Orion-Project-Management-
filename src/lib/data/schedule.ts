import "server-only";
import { ticketRef } from "@/lib/aftersales";
import { maltaLocalToISO } from "@/lib/attendance";
import { addDays } from "@/lib/maintenance";
import type { createClient } from "@/lib/supabase/server";
import type { AsLookups, BookTarget, Booking, LeaveMark, MaintListItem } from "@/types/aftersales";
import type { TicketStatus } from "@/types/database";
import type { MaintKind } from "@/lib/maintenance";

type Db = Awaited<ReturnType<typeof createClient>>;

type Raw = {
  id: string;
  ticket_id: string | null;
  plan_id: string | null;
  starts_at: string;
  ends_at: string;
  mode: "onsite" | "remote";
  note: string | null;
  status: Booking["status"];
  visit_id: string | null;
  created_by: string | null;
  customer_emailed_at: string | null;
  email_to: string | null;
  email_error: string | null;
  ticket: { id: string; number: number; subject: string; status: TicketStatus; customer_id: string | null; site_id: string | null; contact_id: string | null } | null;
  plan: { id: string; title: string; kind: MaintKind; customer_id: string; site_id: string | null } | null;
  people: { user_id: string }[];
};

const SELECT =
  "*, ticket:as_tickets(id, number, subject, status, customer_id, site_id, contact_id), plan:as_maint_plans(id, title, kind, customer_id, site_id), people:as_booking_people(user_id)";

/** The email a confirmation goes to: the ticket's contact, else the customer's first contact with an email. */
export function customerEmail(lookups: AsLookups, customerId: string | null, contactId?: string | null) {
  const contact = contactId ? lookups.contacts.find((c) => c.id === contactId && c.email) : undefined;
  if (contact) return contact.email;
  return (customerId && lookups.contacts.find((c) => c.customer_id === customerId && c.email)?.email) || null;
}

function shape(r: Raw, lookups: AsLookups): Booking {
  const customerId = r.ticket?.customer_id ?? r.plan?.customer_id ?? null;
  const siteId = r.ticket?.site_id ?? r.plan?.site_id ?? null;
  const c = customerId ? lookups.customers.find((x) => x.id === customerId) : undefined;
  const s = siteId ? lookups.sites.find((x) => x.id === siteId) : undefined;
  return {
    id: r.id,
    ticket_id: r.ticket_id,
    plan_id: r.plan_id,
    starts_at: r.starts_at,
    ends_at: r.ends_at,
    mode: r.mode,
    note: r.note,
    status: r.status,
    visit_id: r.visit_id,
    created_by: r.created_by,
    people: (r.people ?? []).map((p) => p.user_id),
    ticket: r.ticket ? { id: r.ticket.id, number: r.ticket.number, subject: r.ticket.subject, status: r.ticket.status } : null,
    plan: r.plan ? { id: r.plan.id, title: r.plan.title, kind: r.plan.kind } : null,
    customer: c ? { id: c.id, name: c.name } : null,
    site: s ? { id: s.id, name: s.name, address: s.address } : null,
    customer_email: customerEmail(lookups, customerId, r.ticket?.contact_id),
    emailed_at: r.customer_emailed_at,
    email_to: r.email_to,
    email_error: r.email_error,
  };
}

/** Bookings between two Malta days (inclusive). null when database update 0066 hasn't been run. */
export async function loadBookings(supabase: Db, from: string, to: string, lookups: AsLookups): Promise<Booking[] | null> {
  const { data, error } = await supabase
    .from("as_bookings")
    .select(SELECT)
    .gte("starts_at", maltaLocalToISO(`${from}T00:00`)!)
    .lt("starts_at", maltaLocalToISO(`${addDays(to, 1)}T00:00`)!)
    .neq("status", "cancelled")
    .order("starts_at")
    .limit(2000);
  if (error) return null;
  return (data as unknown as Raw[]).map((r) => shape(r, lookups));
}

/** A ticket's or plan's bookings from today on (and the last few done), for its page. [] before 0066. */
export async function loadBookingsFor(supabase: Db, where: { ticketId?: string; planId?: string }, lookups: AsLookups): Promise<Booking[]> {
  let q = supabase.from("as_bookings").select(SELECT).neq("status", "cancelled").order("starts_at").limit(50);
  if (where.ticketId && where.planId) q = q.or(`ticket_id.eq.${where.ticketId},plan_id.eq.${where.planId}`);
  else if (where.ticketId) q = q.eq("ticket_id", where.ticketId);
  else if (where.planId) q = q.eq("plan_id", where.planId);
  else return [];
  const { data, error } = await q.gte("ends_at", new Date(Date.now() - 14 * 86400000).toISOString());
  if (error) return [];
  return (data as unknown as Raw[]).map((r) => shape(r, lookups));
}

/**
 * Who is off (approved leave, no details): everyone's, for everyone (database update 0067).
 * Before 0067: only the Aftersales team's, for Aftersales users (0066), else nothing.
 */
export async function loadScheduleLeave(supabase: Db, from: string, to: string): Promise<LeaveMark[]> {
  const team = await supabase.rpc("schedule_leave", { p_from: from, p_to: to });
  if (!team.error) return (team.data ?? []).map((l) => ({ ...l, hours: Number(l.hours) }));
  const { data, error } = await supabase.rpc("as_schedule_leave", { p_from: from, p_to: to });
  if (error) return [];
  return (data ?? []).map((l) => ({ ...l, hours: Number(l.hours) }));
}

/** What a visit can be booked on: open tickets, and maintenance plans that need visits. */
export async function loadBookTargets(supabase: Db, lookups: AsLookups, plans: MaintListItem[] | null): Promise<BookTarget[]> {
  const { data: tickets } = await supabase
    .from("as_tickets")
    .select("id, number, subject, customer_id, site_id, contact_id, assigned_to")
    .in("status", ["new", "assigned", "in_progress", "waiting"])
    .order("number", { ascending: false })
    .limit(500);
  const where = (customerId: string | null, siteId: string | null) =>
    [lookups.customers.find((c) => c.id === customerId)?.name, lookups.sites.find((s) => s.id === siteId)?.name].filter(Boolean).join(" · ");
  const maintTickets = new Set((plans ?? []).map((p) => p.open_ticket?.id).filter(Boolean));
  const out: BookTarget[] = (tickets ?? [])
    .filter((t) => !maintTickets.has(t.id))
    .map((t) => ({
      key: `t:${t.id}`,
      ticket_id: t.id,
      plan_id: null,
      label: `${ticketRef(t.number)} · ${t.subject}`,
      sub: where(t.customer_id, t.site_id),
      customer_email: customerEmail(lookups, t.customer_id, t.contact_id),
      assigned_to: t.assigned_to,
      kind: "ticket" as const,
    }));
  for (const p of plans ?? []) {
    if (p.status !== "active" || p.kind === "renewal") continue;
    out.push(planTarget(p, lookups));
  }
  return out;
}

export function planTarget(p: Pick<MaintListItem, "id" | "title" | "customer" | "site" | "assigned_to" | "open_ticket">, lookups: AsLookups): BookTarget {
  return {
    key: `p:${p.id}`,
    ticket_id: p.open_ticket?.id ?? null,
    plan_id: p.id,
    label: p.open_ticket ? `${ticketRef(p.open_ticket.number)} · ${p.title}` : p.title,
    sub: [p.customer.name, p.site?.name].filter(Boolean).join(" · "),
    customer_email: customerEmail(lookups, p.customer.id),
    assigned_to: p.assigned_to,
    kind: "maintenance",
  };
}
