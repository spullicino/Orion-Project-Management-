"use client";

import { CustomerDetail } from "@/components/aftersales/customers-view";
import { AccountCard, ContactCrmInfo, SiteContacts, TimelineCard, type CrmAccountView, type CrmContactView, type SiteContactView } from "@/components/crm/client-crm";
import type { ActivityKind, FollowUp, TimelineEntry } from "@/lib/crm";
import type { AsCustomer, AsLookups, ProjectOption, TicketRow } from "@/types/aftersales";

/** What the CRM adds to a client's page (database update 0076). */
export type CrmView = {
  level: "viewer" | "agent" | "manager";
  me: string;
  account: CrmAccountView;
  parent: { id: string; name: string } | null;
  children: { id: string; name: string }[];
  contacts: CrmContactView[];
  siteContacts: SiteContactView[];
  timeline: TimelineEntry[];
  openFollowUps: FollowUp[];
  people: { id: string; name: string }[];
  openLog: ActivityKind | null;
  /** Database update 0077 is in: offer New opportunity here. */
  pipeline?: boolean;
};

/**
 * Client 360: the Clients & sites page with the CRM's account details, next action and timeline. Without
 * CRM (or before database update 0076) it's exactly the page Aftersales users had.
 */
export function ClientPage({
  customer,
  lookups,
  tickets,
  projects,
  isManager,
  canSell,
  logo,
  today,
  nowMs,
  openNewTicket,
  aftersales,
  crm,
}: {
  customer: AsCustomer;
  lookups: AsLookups;
  tickets: TicketRow[];
  projects: ProjectOption[];
  isManager: boolean;
  canSell: boolean;
  logo: React.ReactNode;
  today: string;
  nowMs: number;
  openNewTicket: boolean;
  aftersales: boolean;
  crm: CrmView | null;
}) {
  const canEdit = !!crm && crm.level !== "viewer";
  const contacts = lookups.contacts.filter((c) => c.customer_id === customer.id);
  const sites = lookups.sites.filter((s) => s.customer_id === customer.id);
  return (
    <CustomerDetail
      customer={customer}
      lookups={lookups}
      tickets={tickets}
      projects={projects}
      isManager={isManager}
      canSell={canSell}
      logo={logo}
      today={today}
      nowMs={nowMs}
      openNewTicket={openNewTicket}
      aftersales={aftersales}
      crm={
        crm ? (
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="grid content-start gap-4">
              <AccountCard account={crm.account} parent={crm.parent} groupCompanies={crm.children} people={crm.people} customers={lookups.customers.map((c) => ({ id: c.id, name: c.name }))} canEdit={canEdit} />
            </div>
            <div className="grid content-start gap-4 lg:row-span-2">
              <TimelineCard
                customerId={customer.id}
                timeline={crm.timeline}
                openFollowUps={crm.openFollowUps}
                contacts={contacts}
                sites={sites}
                people={crm.people}
                me={crm.me}
                level={crm.level}
                nowMs={nowMs}
                openLog={crm.openLog}
                pipeline={crm.pipeline}
              />
            </div>
          </div>
        ) : null
      }
      contactExtra={crm ? (c) => <ContactCrmInfo contact={c} crm={crm.contacts.find((x) => x.id === c.id)} canEdit={canEdit} /> : undefined}
      siteExtra={crm ? (s) => <SiteContacts site={s} contacts={contacts} links={crm.siteContacts} canEdit={canEdit || aftersales} /> : undefined}
    />
  );
}
