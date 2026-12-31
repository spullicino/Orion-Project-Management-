import type { Metadata } from "next";
import { VisitsHome } from "@/components/aftersales/visits-home";
import { hasRole } from "@/lib/auth/roles";
import { loadLookups } from "@/lib/data/aftersales";
import { loadBookings } from "@/lib/data/schedule";
import { loadRecentVisits } from "@/lib/data/visits";
import { requireModule } from "@/lib/modules";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Visits · Aftersales" };
const maltaToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Malta" }).format(new Date());
const shift = (day: string, n: number) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const nowMs = () => Date.now();

/**
 * Aftersales → Visits: the trips to site (and remote sessions) — booked, today, and done.
 * (Was "Schedule" here; the Schedule is the calendar in the top bar, for everyone.)
 */
export default async function VisitsPage() {
  const { profile } = await requireModule("aftersales");
  const today = maltaToday();
  const supabase = await createClient();
  const lookups = await loadLookups(supabase);
  const [bookings, recent] = await Promise.all([loadBookings(supabase, shift(today, -14), shift(today, 30), lookups), loadRecentVisits(supabase, 14, nowMs())]);
  return (
    <VisitsHome
      today={today}
      bookings={bookings ?? []}
      needsUpdate={!bookings}
      recent={recent.map((v) => ({
        ...v,
        customer: lookups.customers.find((c) => c.id === v.ticket.customer_id)?.name ?? null,
        site: lookups.sites.find((s) => s.id === v.ticket.site_id)?.name ?? null,
      }))}
      people={lookups.people}
      meId={profile.id}
      canWork={hasRole(profile.role, "technician")}
    />
  );
}
