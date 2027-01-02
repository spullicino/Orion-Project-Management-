/** Clients & sites list filters (24E). Pure, so it can be tested. */
import type { AsCustomer, AsLookups } from "@/types/aftersales";

export type ClientFilter = "no_contact" | "no_owner" | "no_site" | "duplicate" | "open_tickets";
/** What the CRM adds to the list: owner names, each client's next open follow-up, and possible duplicates. */
export type ClientCrm = {
  owners: Record<string, string>;
  next: Record<string, { subject: string; due_at: string }>;
  duplicates: Record<string, { id: string; name: string; reasons: string }>;
};

export const CLIENT_FILTERS: { key: ClientFilter; label: string; crm?: boolean }[] = [
  { key: "no_contact", label: "No contact" },
  { key: "no_owner", label: "No owner", crm: true },
  { key: "no_site", label: "No site" },
  { key: "duplicate", label: "Possible duplicate", crm: true },
  { key: "open_tickets", label: "Has open tickets" },
];

export function clientMatches(f: ClientFilter, c: Pick<AsCustomer, "id"> & { owner_id?: string | null }, lookups: Pick<AsLookups, "contacts" | "sites">, openCounts: Record<string, number>, crm?: ClientCrm): boolean {
  switch (f) {
    case "no_contact":
      return !lookups.contacts.some((k) => k.customer_id === c.id);
    case "no_owner":
      return !!crm && !c.owner_id;
    case "no_site":
      return !lookups.sites.some((s) => s.customer_id === c.id);
    case "duplicate":
      return !!crm?.duplicates[c.id];
    case "open_tickets":
      return (openCounts[c.id] ?? 0) > 0;
  }
}
