import { notFound } from "next/navigation";
import { DevMain } from "@/dev/dev-main";
import { AftersalesTabs } from "@/components/aftersales/aftersales-tabs";
import { MaintHome } from "@/components/aftersales/maint-home";
import { MaintPlanView } from "@/components/aftersales/maint-plan-view";
import { MaintReportView } from "@/components/aftersales/maint-report-view";
import { MaintenanceView } from "@/components/aftersales/maintenance-view";
import type { AsLookups, MaintListItem } from "@/types/aftersales";

const maltaToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Malta" }).format(new Date());

/** Development-only: Maintenance screens with sample data (?page=list|plan|undated|new|home|report). */
export default async function MaintenancePreview({ searchParams }: { searchParams: Promise<{ page?: string; shell?: string }> }) {
  if (process.env.NODE_ENV !== "development") notFound();
  const page = (await searchParams).page ?? "list";
  const today = maltaToday();
  const shift = (days: number) => {
    const d = new Date(`${today}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
  };
  const lookups: AsLookups = {
    people: [
      { id: "me", name: "Sarah Pullicino", level: "manager" },
      { id: "u2", name: "Joe Vella", level: "agent" },
    ],
    categories: [],
    customers: [
      { id: "k1", name: "Harbour View Hotel", kind: "company", phone: null, address: "Sliema", notes: null, client_id: null },
      { id: "k2", name: "Solair Owners Association", kind: "company", phone: null, address: null, notes: null, client_id: null },
      { id: "k3", name: "Borg & Partners Advocates", kind: "company", phone: null, address: null, notes: null, client_id: null },
    ],
    contacts: [],
    sites: [
      { id: "s1", customer_id: "k1", name: "Main building", address: "Tower Road, Sliema", handover_date: null, warranty_end: null, project_id: null, notes: null },
      { id: "s2", customer_id: "k2", name: "Solair Apartments – Block B", address: null, handover_date: null, warranty_end: null, project_id: null, notes: null },
    ],
  };
  const base = { status: "active" as const, remind_days: 14, last_done: null, project_id: null, open_ticket: null, supplier: null, equipment_count: 0 };
  const plans: MaintListItem[] = [
    { ...base, id: "p1", kind: "equipment", title: "Fire extinguishers – yearly service", every_unit: "years", every_count: 1, next_due: shift(-4), due: shift(-4), customer: { id: "k1", name: "Harbour View Hotel" }, site: { id: "s1", name: "Main building" }, assigned_to: "u2", assigned_name: "Joe Vella", equipment_count: 14, open_ticket: { id: "t", number: 1031, status: "assigned" } },
    { ...base, id: "p2", kind: "visit", title: "Six-monthly AC service", every_unit: "months", every_count: 6, next_due: shift(9), due: shift(9), customer: { id: "k2", name: "Solair Owners Association" }, site: { id: "s2", name: "Solair Apartments – Block B" }, assigned_to: "u2", assigned_name: "Joe Vella", equipment_count: 6 },
    { ...base, id: "p3", kind: "renewal", title: "PBX yearly subscription", every_unit: "years", every_count: 1, next_due: shift(16), due: shift(16), remind_days: 30, customer: { id: "k3", name: "Borg & Partners Advocates" }, site: null, assigned_to: "me", assigned_name: "Sarah Pullicino", supplier: "3CX" },
    { ...base, id: "p4", kind: "visit", title: "Fire alarm panel – quarterly check", every_unit: "months", every_count: 3, next_due: shift(45), due: shift(45), customer: { id: "k2", name: "Solair Owners Association" }, site: { id: "s2", name: "Solair Apartments – Block B" }, assigned_to: null, assigned_name: null },
    { ...base, id: "p5", kind: "renewal", title: "Microsoft 365 licences", every_unit: "years", every_count: 1, next_due: shift(200), due: shift(200), customer: { id: "k3", name: "Borg & Partners Advocates" }, site: null, assigned_to: "me", assigned_name: "Sarah Pullicino", supplier: "Microsoft" },
    { ...base, id: "p6", kind: "visit", title: "CCTV yearly check", every_unit: "years", every_count: 1, next_due: null, due: null, customer: { id: "k1", name: "Harbour View Hotel" }, site: { id: "s1", name: "Main building" }, assigned_to: "me", assigned_name: "Sarah Pullicino" },
  ];
  return (
    <DevMain shell={(await searchParams).shell === "1"} className="mx-auto max-w-5xl p-4 md:p-8">
      <AftersalesTabs canManage />
      {page === "home" ? (
        <MaintHome plans={plans} meId="me" today={today} manager />
      ) : page === "report" ? (
        <MaintReportView
          month={today.slice(0, 7)}
          months={[today.slice(0, 7)]}
          isPast={false}
          data={{
            done: [
              { id: "h1", plan_id: "p2", title: "Six-monthly AC service", kind: "visit", customer: "Solair Owners Association", site: "Solair Apartments – Block B", done_on: shift(-6), due_was: shift(-8), done_by: "Joe Vella", done_by_id: "u2", ticket_number: 1027, equipment_count: 6, notes: null },
              { id: "h2", plan_id: "p5", title: "Microsoft 365 licences", kind: "renewal", customer: "Borg & Partners Advocates", site: null, done_on: shift(-3), due_was: shift(-1), done_by: "Sarah Pullicino", done_by_id: "me", ticket_number: null, equipment_count: 0, notes: null },
            ],
            undated: 1,
            open: [{ plan_id: "p1", title: "Fire extinguishers – yearly service", kind: "equipment", customer: "Harbour View Hotel", site: "Main building", due: shift(-4), assigned: "Joe Vella", assigned_id: "u2" }],
          }}
        />
      ) : page === "undated" ? (
        <MaintPlanView
          plan={{ id: "p6", customer_id: "k1", site_id: "s1", project_id: null, kind: "visit", title: "CCTV yearly check", notes: null, every_unit: "years", every_count: 1, next_due: null, remind_days: 14, assigned_to: "me", status: "active", last_done: null, supplier: null, reference: null, notice_days: null, open_ticket_id: null }}
          equipment={[]}
          history={[]}
          openTicket={null}
          lookups={lookups}
          projects={[]}
          canManage
          meId="me"
          today={today}
        />
      ) : page === "plan" ? (
        <MaintPlanView
          plan={{ id: "p1", customer_id: "k1", site_id: "s1", project_id: null, kind: "equipment", title: "Fire extinguishers – yearly service", notes: "Keys at reception. Kitchen units are in the back store.", every_unit: "years", every_count: 1, next_due: shift(-4), remind_days: 14, assigned_to: "u2", status: "active", last_done: shift(-369), supplier: null, reference: null, notice_days: null, open_ticket_id: "t" }}
          equipment={[
            { id: "e1", plan_id: "p1", location: "Reception", kind: "CO2 extinguisher", size: "2 kg", serial: "FX-20391", manufactured: "2021-05-01", last_service: shift(-369), next_test: null, status: "active", notes: null, position: 0 },
            { id: "e2", plan_id: "p1", location: "Kitchen", kind: "Foam extinguisher", size: "6 L", serial: null, manufactured: "2019-02-01", last_service: shift(-369), next_test: shift(-10), status: "active", notes: "Due for 5-yearly refill", position: 1 },
            { id: "e3", plan_id: "p1", location: "Level 2 corridor", kind: "Powder extinguisher", size: "6 kg", serial: null, manufactured: null, last_service: shift(-369), next_test: null, status: "replaced", notes: null, position: 2 },
          ]}
          history={[{ id: "h1", done_on: shift(-369), due_was: shift(-365), done_by: "u2", done_by_name: "Joe Vella", notes: "All units serviced, tags updated. Powder unit on level 2 replaced.", ticket_number: 980, equipment_count: 3 }]}
          openTicket={{ number: 1031, status: "assigned" }}
          lookups={lookups}
          projects={[]}
          canManage
          meId="me"
          today={today}
        />
      ) : (
        <MaintenanceView plans={plans} lookups={lookups} projects={[{ id: "pr1", name: "Harbour View Hotel – Fire Alarm Upgrade" }]} canManage meId="me" today={today} preset={page === "new" ? { title: "Maintenance – Harbour View Hotel – Fire Alarm Upgrade", projectId: "pr1", customer: { id: "k1", name: "Harbour View Hotel" }, siteId: "s1" } : null} />
      )}
    </DevMain>
  );
}
