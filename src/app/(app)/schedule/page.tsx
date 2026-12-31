import type { Metadata } from "next";
import { ScheduleView, type MaintDue } from "@/components/aftersales/schedule-view";
import { maintenanceReturn } from "@/lib/aftersales-model";
import { hasRole } from "@/lib/auth/roles";
import { requireActiveProfile } from "@/lib/auth/session";
import { loadLookups } from "@/lib/data/aftersales";
import { loadMaintList } from "@/lib/data/maintenance";
import { loadBookTargets, loadBookings, loadScheduleLeave } from "@/lib/data/schedule";
import { occurrences } from "@/lib/maintenance";
import { getModuleLevel } from "@/lib/modules";
import { type ScheduleView as View, viewRange } from "@/lib/schedule";
import { createClient } from "@/lib/supabase/server";
import type { AsPerson, BookTarget, Booking } from "@/types/aftersales";

export const metadata: Metadata = { title: "Schedule" };
const maltaToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Malta" }).format(new Date());
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The Schedule (📅 in the top bar): who is off, for everyone — plus booked visits and
 * maintenance due for people with Aftersales.
 */
export default async function SchedulePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const profile = await requireActiveProfile();
  const level = await getModuleLevel(profile, "aftersales");
  const sp = await searchParams;
  const today = maltaToday();
  const view: View = sp.view === "day" || sp.view === "month" ? sp.view : "week";
  const date = sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) && !Number.isNaN(Date.parse(sp.date)) ? sp.date : today;
  // Managers and administrators open on everyone's; others on their own.
  const seesAll = profile.role === "admin" || profile.role === "manager" || level === "manager";
  const who = sp.who === "all" || sp.who === "me" || (sp.who && UUID.test(sp.who)) ? sp.who : seesAll ? "all" : "me";
  const { from, to } = viewRange(view, date);
  const supabase = await createClient();

  const leave = await loadScheduleLeave(supabase, from, to);
  let bookings: Booking[] = [];
  let people: AsPerson[] = [];
  let targets: BookTarget[] = [];
  let due: MaintDue[] = [];
  let undated: MaintDue[] = [];
  let needsUpdate = false;
  const canWork = !!level && hasRole(profile.role, "technician");

  if (level) {
    const lookups = await loadLookups(supabase);
    people = lookups.people;
    const [loaded, plans] = await Promise.all([loadBookings(supabase, from, to, lookups), loadMaintList(supabase)]);
    needsUpdate = !loaded;
    bookings = loaded ?? [];
    if (canWork && loaded) targets = await loadBookTargets(supabase, lookups, plans);
    const visitPlans = (plans ?? []).filter((p) => p.status === "active" && p.kind !== "renewal");
    const item = (p: (typeof visitPlans)[number], day: string): MaintDue => ({
      key: `p:${p.id}`,
      plan_id: p.id,
      ticket_id: p.open_ticket?.id ?? null,
      day,
      title: p.title,
      kind: p.kind,
      customer: p.customer.name,
      site: p.site?.name ?? null,
      assigned_to: p.assigned_to,
    });
    due = visitPlans
      .filter((p) => p.due)
      .flatMap((p) => {
        const dates = new Set(occurrences(p, from, to));
        if (p.due !== p.next_due && p.due! >= from && p.due! <= to) dates.add(p.due!);
        return [...dates].map((d) => item(p, d));
      });
    undated = visitPlans.filter((p) => !p.due).map((p) => item(p, ""));
  }
  // People who are off this period also go in the "whose schedule" list.
  for (const l of leave) if (l.name && !people.some((p) => p.id === l.user_id)) people = [...people, { id: l.user_id, name: l.name, level: "agent" }];
  people = [...people].sort((a, b) => a.name.localeCompare(b.name));

  return (
    <ScheduleView
      view={view}
      date={date}
      today={today}
      who={who}
      meId={profile.id}
      canWork={canWork && !needsUpdate}
      aftersales={!!level}
      notice={needsUpdate ? "Booked visits need database update 0066 — an administrator runs it once in Supabase → SQL Editor." : null}
      bookings={bookings}
      leave={leave}
      due={due}
      undated={undated}
      people={people}
      targets={targets}
      focus={sp.booking && UUID.test(sp.booking) ? sp.booking : null}
      openBook={sp.book === "1"}
      bookPlan={sp.plan && UUID.test(sp.plan) ? sp.plan : null}
      returnTo={maintenanceReturn(sp.back)}
    />
  );
}
