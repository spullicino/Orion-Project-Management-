import type { Metadata } from "next";
import { ScheduleView, type MaintDue } from "@/components/aftersales/schedule-view";
import { hasRole } from "@/lib/auth/roles";
import { loadLookups } from "@/lib/data/aftersales";
import { loadMaintList } from "@/lib/data/maintenance";
import { loadBookTargets, loadBookings, loadScheduleLeave } from "@/lib/data/schedule";
import { occurrences } from "@/lib/maintenance";
import { requireModule } from "@/lib/modules";
import { type ScheduleView as View, viewRange } from "@/lib/schedule";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Schedule · Aftersales" };
const maltaToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Malta" }).format(new Date());
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function SchedulePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { profile, level } = await requireModule("aftersales");
  const sp = await searchParams;
  const today = maltaToday();
  const view: View = sp.view === "day" || sp.view === "month" ? sp.view : "week";
  const date = sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) && !Number.isNaN(Date.parse(sp.date)) ? sp.date : today;
  // Technicians open on their own schedule; managers and administrators on everyone's.
  const seesAll = level === "manager" || profile.role === "admin" || profile.role === "manager";
  const who = sp.who === "all" || sp.who === "me" || (sp.who && UUID.test(sp.who)) ? sp.who : seesAll ? "all" : "me";
  const { from, to } = viewRange(view, date);

  const supabase = await createClient();
  const lookups = await loadLookups(supabase);
  const [bookings, leave, plans] = await Promise.all([loadBookings(supabase, from, to, lookups), loadScheduleLeave(supabase, from, to), loadMaintList(supabase)]);
  if (!bookings) {
    return (
      <div className="rounded-xl border border-dashed p-6 text-sm">
        <p className="font-medium">The Schedule needs database update 0066.</p>
        <p className="mt-1 text-muted-foreground">An administrator runs it once in Supabase → SQL Editor.</p>
      </div>
    );
  }
  const canWork = hasRole(profile.role, "technician");
  const targets = canWork ? await loadBookTargets(supabase, lookups, plans) : [];
  const visitPlans = (plans ?? []).filter((p) => p.status === "active" && p.kind !== "renewal");
  const due: MaintDue[] = visitPlans
    .filter((p) => p.due)
    .flatMap((p) => {
      const dates = new Set(occurrences(p, from, to));
      if (p.due !== p.next_due && p.due! >= from && p.due! <= to) dates.add(p.due!);
      return [...dates].map((day) => ({ key: `p:${p.id}`, plan_id: p.id, ticket_id: p.open_ticket?.id ?? null, day, title: p.title, kind: p.kind, customer: p.customer.name, site: p.site?.name ?? null, assigned_to: p.assigned_to }));
    });
  const undated: MaintDue[] = visitPlans
    .filter((p) => !p.due)
    .map((p) => ({ key: `p:${p.id}`, plan_id: p.id, ticket_id: p.open_ticket?.id ?? null, day: "", title: p.title, kind: p.kind, customer: p.customer.name, site: p.site?.name ?? null, assigned_to: p.assigned_to }));

  return (
    <ScheduleView
      view={view}
      date={date}
      today={today}
      who={who}
      meId={profile.id}
      canWork={canWork}
      bookings={bookings}
      leave={leave}
      due={due}
      undated={undated}
      people={lookups.people}
      targets={targets}
      focus={sp.booking && UUID.test(sp.booking) ? sp.booking : null}
    />
  );
}
