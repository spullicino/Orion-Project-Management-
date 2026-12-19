import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BookingsSection } from "@/components/aftersales/bookings-section";
import { MaintPlanView } from "@/components/aftersales/maint-plan-view";
import { loadLookups } from "@/lib/data/aftersales";
import { canManageMaint } from "@/lib/data/maintenance";
import { loadBookingsFor, planTarget } from "@/lib/data/schedule";
import { hasRole } from "@/lib/auth/roles";
import { requireModule } from "@/lib/modules";
import { createClient } from "@/lib/supabase/server";
import { fullName } from "@/lib/utils";
import type { MaintEquipment, MaintHistory, MaintPlan } from "@/types/aftersales";

export const metadata: Metadata = { title: "Maintenance plan · Aftersales" };
const maltaToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Malta" }).format(new Date());
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function MaintPlanPage({ params }: { params: Promise<{ id: string }> }) {
  const { profile, level } = await requireModule("aftersales");
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const supabase = await createClient();
  const { data: plan } = await supabase.from("as_maint_plans").select("*").eq("id", id).maybeSingle();
  if (!plan) notFound();
  const [lookups, { data: equipment }, { data: history }, { data: projects }] = await Promise.all([
    loadLookups(supabase),
    supabase.from("as_maint_equipment").select("*").eq("plan_id", id).order("position").order("created_at"),
    supabase.from("as_maint_history").select("*").eq("plan_id", id).order("done_on", { ascending: false }).order("created_at", { ascending: false }).limit(200),
    supabase.from("projects").select("id, name").eq("is_template", false).order("name"),
  ]);
  const ticketIds = [...new Set([plan.open_ticket_id, ...(history ?? []).map((h) => h.ticket_id)].filter((x): x is string => !!x))];
  const doneBy = [...new Set((history ?? []).map((h) => h.done_by).filter((x): x is string => !!x))];
  const [{ data: tickets }, { data: people }] = await Promise.all([
    ticketIds.length ? supabase.from("as_tickets").select("id, number, status").in("id", ticketIds) : Promise.resolve({ data: [] as { id: string; number: number; status: string }[] }),
    doneBy.length ? supabase.from("profiles").select("id, first_name, last_name, email").in("id", doneBy) : Promise.resolve({ data: [] as { id: string; first_name: string; last_name: string; email: string }[] }),
  ]);
  const ticketNo = (t: string | null) => (t ? (tickets?.find((x) => x.id === t)?.number ?? null) : null);
  const lines: MaintHistory[] = (history ?? []).map((h) => {
    const p = people?.find((x) => x.id === h.done_by);
    return { id: h.id, done_on: h.done_on, due_was: h.due_was, done_by: h.done_by, done_by_name: p ? fullName(p) : null, notes: h.notes, ticket_number: ticketNo(h.ticket_id), equipment_count: h.equipment.length };
  });
  const open = plan.open_ticket_id ? tickets?.find((t) => t.id === plan.open_ticket_id) : undefined;
  const bookings = await loadBookingsFor(supabase, { planId: plan.id, ticketId: plan.open_ticket_id ?? undefined }, lookups);
  const customer = lookups.customers.find((c) => c.id === plan.customer_id);
  const site = lookups.sites.find((s) => s.id === plan.site_id);
  const target = planTarget(
    {
      id: plan.id,
      title: plan.title,
      customer: { id: plan.customer_id, name: customer?.name ?? "" },
      site: site ? { id: site.id, name: site.name } : null,
      assigned_to: plan.assigned_to,
      open_ticket: open ? { id: open.id, number: open.number, status: open.status as never } : null,
    },
    lookups,
  );
  return (
    <MaintPlanView
      plan={plan as MaintPlan}
      equipment={(equipment ?? []) as MaintEquipment[]}
      history={lines}
      openTicket={open ? { number: open.number, status: open.status } : null}
      lookups={lookups}
      projects={projects ?? []}
      canManage={canManageMaint(profile.role, level)}
      meId={profile.id}
      today={maltaToday()}
      bookings={<BookingsSection target={target} bookings={bookings} people={lookups.people} canWork={hasRole(profile.role, "technician")} today={maltaToday()} />}
    />
  );
}
