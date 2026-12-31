import { notFound } from "next/navigation";
import { DevMain } from "@/dev/dev-main";
import { AftersalesTabs } from "@/components/aftersales/aftersales-tabs";
import { BookingsSection } from "@/components/aftersales/bookings-section";
import { ScheduleView, type MaintDue } from "@/components/aftersales/schedule-view";
import { maltaLocalToISO } from "@/lib/attendance";
import type { ScheduleView as View } from "@/lib/schedule";
import type { AsPerson, BookTarget, Booking, LeaveMark } from "@/types/aftersales";
import { BookDemo } from "./book-demo";

const maltaToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Malta" }).format(new Date());

/** Development-only: the Aftersales Schedule with sample data (?view=day|week|month, ?page=book|details|ticket, ?who=all|me, ?aftersales=0 for someone without Aftersales). */
export default async function SchedulePreview({ searchParams }: { searchParams: Promise<{ view?: string; page?: string; who?: string; aftersales?: string; book?: string; shell?: string }> }) {
  if (process.env.NODE_ENV !== "development") notFound();
  const sp = await searchParams;
  const today = maltaToday();
  const shift = (days: number) => {
    const d = new Date(`${today}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
  };
  const people: AsPerson[] = [
    { id: "me", name: "Sarah Pullicino", level: "manager" },
    { id: "u2", name: "Joe Vella", level: "agent" },
    { id: "u3", name: "Neriku Borg", level: "agent" },
  ];
  const at = (day: string, time: string, min: number) => {
    const s = maltaLocalToISO(`${day}T${time}`)!;
    return { starts_at: s, ends_at: new Date(new Date(s).getTime() + min * 60000).toISOString() };
  };
  const base = { note: null, status: "booked" as const, visit_id: null, created_by: "me", emailed_at: null, email_to: null, email_error: null, customer_email: "reception@harbourview.com.mt" };
  const bookings: Booking[] = [
    { ...base, id: "b1", ticket_id: "t1", plan_id: null, ...at(today, "08:30", 120), mode: "onsite", people: ["u2"], ticket: { id: "t1", number: 1042, subject: "Lift alarm not working on level 3", status: "assigned" }, plan: null, customer: { id: "k1", name: "Harbour View Hotel" }, site: { id: "s1", name: "Main building", address: "Tower Road, Sliema" }, note: "Ask for Mario at reception. Bring the long ladder.", emailed_at: new Date().toISOString(), email_to: "reception@harbourview.com.mt" },
    { ...base, id: "b2", ticket_id: "t2", plan_id: null, ...at(today, "11:00", 60), mode: "remote", people: ["u3"], ticket: { id: "t2", number: 1045, subject: "PBX: extension 204 can't call out", status: "in_progress" }, plan: null, customer: { id: "k3", name: "Borg & Partners Advocates" }, site: null },
    { ...base, id: "b3", ticket_id: "t3", plan_id: "p2", ...at(today, "14:00", 180), mode: "onsite", people: ["u2", "u3"], ticket: { id: "t3", number: 1039, subject: "Maintenance: Six-monthly AC service", status: "assigned" }, plan: { id: "p2", title: "Six-monthly AC service", kind: "visit" }, customer: { id: "k2", name: "Solair Owners Association" }, site: { id: "s2", name: "Solair Apartments – Block B", address: "Triq il-Qawra, St Paul's Bay" } },
    { ...base, id: "b4", ticket_id: "t4", plan_id: null, ...at(shift(1), "09:00", 90), mode: "onsite", people: ["me"], ticket: { id: "t4", number: 1047, subject: "CCTV camera 5 offline", status: "new" }, plan: null, customer: { id: "k1", name: "Harbour View Hotel" }, site: { id: "s1", name: "Main building", address: "Tower Road, Sliema" } },
    { ...base, id: "b5", ticket_id: null, plan_id: "p4", ...at(shift(2), "10:00", 240), mode: "onsite", people: [], ticket: null, plan: { id: "p4", title: "Fire alarm panel – quarterly check", kind: "visit" }, customer: { id: "k2", name: "Solair Owners Association" }, site: { id: "s2", name: "Solair Apartments – Block B", address: null } },
    { ...base, id: "b6", ticket_id: "t5", plan_id: null, ...at(shift(-1), "15:00", 60), mode: "onsite", status: "done", visit_id: "v1", people: ["u2"], ticket: { id: "t5", number: 1036, subject: "Data point in boardroom dead", status: "in_progress" }, plan: null, customer: { id: "k3", name: "Borg & Partners Advocates" }, site: null },
  ];
  const leave: LeaveMark[] = [
    { user_id: "u3", day: shift(1), part: "day", hours: 8 },
    { user_id: "me", day: today, part: "pm", hours: 4 },
  ];
  const due: MaintDue[] = [
    { key: "p:p1", plan_id: "p1", ticket_id: null, day: shift(3), title: "Fire extinguishers – yearly service", kind: "equipment", customer: "Harbour View Hotel", site: "Main building", assigned_to: "u2" },
    { key: "p:p2", plan_id: "p2", ticket_id: "t3", day: today, title: "Six-monthly AC service", kind: "visit", customer: "Solair Owners Association", site: "Solair Apartments – Block B", assigned_to: "u2" },
  ];
  const undated: MaintDue[] = [{ key: "p:p6", plan_id: "p6", ticket_id: null, day: "", title: "CCTV yearly check", kind: "visit", customer: "Harbour View Hotel", site: "Main building", assigned_to: "me" }];
  const targets: BookTarget[] = [
    { key: "t:t1", ticket_id: "t1", plan_id: null, label: "OGT-1042 · Lift alarm not working on level 3", sub: "Harbour View Hotel · Main building", customer_email: "reception@harbourview.com.mt", assigned_to: "u2", kind: "ticket" },
    { key: "t:t4", ticket_id: "t4", plan_id: null, label: "OGT-1047 · CCTV camera 5 offline", sub: "Harbour View Hotel · Main building", customer_email: "reception@harbourview.com.mt", assigned_to: null, kind: "ticket" },
    { key: "p:p1", ticket_id: null, plan_id: "p1", label: "Fire extinguishers – yearly service", sub: "Harbour View Hotel · Main building", customer_email: null, assigned_to: "u2", kind: "maintenance" },
  ];
  const off = sp.aftersales === "0";
  const named = leave.map((l) => ({ ...l, name: people.find((p) => p.id === l.user_id)!.name }));
  const view: View = sp.view === "day" || sp.view === "month" ? sp.view : "week";
  return (
    <DevMain shell={sp.shell === "1"} className="mx-auto max-w-5xl p-4 md:p-8">
      {!off && <AftersalesTabs canManage />}
      {sp.page === "ticket" ? (
        <BookingsSection target={targets[0]} bookings={bookings.slice(0, 1)} people={people} canWork today={today} />
      ) : (
        <ScheduleView
          view={view}
          date={today}
          today={today}
          who={sp.who ?? "all"}
          meId="me"
          canWork={!off}
          openBook={sp.book === "1"}
          aftersales={!off}
          bookings={off ? [] : bookings}
          leave={named}
          due={off ? [] : due}
          undated={off ? [] : undated}
          people={off ? people.filter((p) => leave.some((l) => l.user_id === p.id)) : people}
          targets={targets}
          focus={sp.page === "details" ? "b1" : null}
        />
      )}
      {sp.page === "book" && <BookDemo target={targets[0]} people={people} today={today} />}
    </DevMain>
  );
}
