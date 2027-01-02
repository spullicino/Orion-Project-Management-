"use client";

import { QuotesCard } from "@/components/crm/quotes-card";
import type { QuoteListItem } from "@/lib/data/quotes";
import { CustomerDetail } from "@/components/aftersales/customers-view";
import { AccountCard, ContactCrmInfo, SiteContacts, TimelineCard, type CrmAccountView, type CrmContactView, type SiteContactView } from "@/components/crm/client-crm";
import { ChartNoAxesColumn, ShieldAlert } from "lucide-react";
import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { maltaWhen, type ActivityKind, type FollowUp, type TimelineEntry } from "@/lib/crm";
import { oppRef, STAGE_LABEL, type Stage } from "@/lib/opportunities";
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
  /** 25A: this client's quotes (null before database update 0080). */
  quotes?: QuoteListItem[] | null;
  /** 24E: this client's opportunities and possible duplicates. */
  opportunities?: { id: string; number: number; title: string; stage: string; next_action: string | null; next_action_at: string | null }[];
  duplicates?: { id: string; name: string; reasons: string }[];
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
      crmActions={crm ? { canEdit, followUpHref: `/clients/${customer.id}?log=follow_up#timeline`, opportunityHref: crm.pipeline ? `/crm?new=1&client=${customer.id}` : undefined } : undefined}
      crm={
        crm ? (
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="grid content-start gap-4">
              <AccountCard account={crm.account} parent={crm.parent} groupCompanies={crm.children} people={crm.people} customers={lookups.customers.map((c) => ({ id: c.id, name: c.name }))} canEdit={canEdit} headerEdit={canEdit} />
              <QualityCard customerId={customer.id} issues={clientIssues(crm, contacts.length)} duplicates={crm.duplicates ?? []} manager={crm.level === "manager"} />
              {crm.pipeline && <OpportunitiesCard customerId={customer.id} items={crm.opportunities ?? []} canAdd={canEdit} />}
              {crm.quotes && <QuotesCard quotes={crm.quotes} newHref={canEdit ? `/crm/quotes/new?client=${customer.id}` : null} />}
            </div>
            <div className="grid content-start gap-4 lg:row-span-2">
              <TimelineCard
                headerActions={canEdit}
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

/** What's missing on this client (24E): the same checks as Data quality. */
export function clientIssues(crm: Pick<CrmView, "account">, contactCount: number): string[] {
  return [contactCount ? null : "No contact", crm.account.owner_id ? null : "No owner", crm.account.account_type ? null : "No account type"].filter((x): x is string => !!x);
}

function QualityCard({ customerId, issues, duplicates, manager }: { customerId: string; issues: string[]; duplicates: NonNullable<CrmView["duplicates"]>; manager: boolean }) {
  if (!issues.length && !duplicates.length) return null;
  return (
    <Card data-client-quality>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <ShieldAlert className="size-5 text-amber-600" aria-hidden /> Data quality
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-2 text-sm">
        {issues.length > 0 && <p>{issues.join(" · ")}</p>}
        {duplicates.map((d) => (
          <p key={d.id} className="rounded-lg bg-amber-50 p-2 text-amber-900 dark:bg-amber-950 dark:text-amber-100" data-client-duplicate>
            Possible duplicate of{" "}
            <Link href={`/clients/${d.id}`} className="font-medium underline underline-offset-2">
              {d.name}
            </Link>
            {d.reasons ? ` — ${d.reasons}` : ""}.{" "}
            {manager && (
              <Link href={`/crm/data-quality?a=${customerId}&b=${d.id}`} className="inline-flex min-h-11 items-center font-medium underline underline-offset-2">
                Compare
              </Link>
            )}
          </p>
        ))}
      </CardContent>
    </Card>
  );
}

function OpportunitiesCard({ customerId, items, canAdd }: { customerId: string; items: NonNullable<CrmView["opportunities"]>; canAdd: boolean }) {
  return (
    <Card data-client-opportunities>
      <CardHeader className="flex-row items-center justify-between gap-2">
        <CardTitle className="flex items-center gap-2 text-base">
          <ChartNoAxesColumn className="size-5 text-primary" aria-hidden /> Opportunities ({items.length})
        </CardTitle>
        {canAdd && (
          <Link href={`/crm?new=1&client=${customerId}`} className="inline-flex h-11 items-center text-sm font-medium text-primary hover:underline md:h-8">
            + New
          </Link>
        )}
      </CardHeader>
      <CardContent className="grid gap-2">
        {items.length === 0 && <p className="text-sm text-muted-foreground">None yet.</p>}
        {items.map((o) => (
          <Link key={o.id} href={`/crm/opportunities/${o.id}`} className="grid min-h-11 gap-0.5 rounded-xl border px-3 py-2 text-sm hover:bg-accent/50">
            <span className="break-words font-medium">
              <span className="text-xs text-muted-foreground">{oppRef(o.number)} </span>
              {o.title}
            </span>
            <span className="text-muted-foreground">
              {STAGE_LABEL[o.stage as Stage] ?? o.stage}
              {o.next_action ? ` · ${o.next_action}${o.next_action_at ? ` — ${maltaWhen(o.next_action_at)}` : ""}` : ""}
            </span>
          </Link>
        ))}
      </CardContent>
    </Card>
  );
}
