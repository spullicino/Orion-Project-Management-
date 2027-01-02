"use client";

import { ArrowLeft, Building2, CalendarClock, Copy, FolderKanban, Globe, KeyRound, Loader2, Mail, MapPin, Pencil, Phone, Plus, Trash2, UserRound } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { deleteContact, deleteCustomer, deleteSite, saveContact, saveCustomer, saveSite, setPortalShared, siteSold } from "@/app/(app)/aftersales/actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useConfirm } from "@/components/ui/confirm";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { FilterChips } from "@/components/ui/filter-chips";
import { clientMatches, CLIENT_FILTERS, type ClientCrm, type ClientFilter } from "@/lib/client-filters";
import { ActiveFilters, FilterBar, SearchBox, sortChip, SortSelect, useSearchText, useUrlState } from "@/components/lists/list-controls";
import { pick, type Option } from "@/lib/list-views";

const CUSTOMER_SORTS: Option<"name" | "tickets" | "sites">[] = [
  { key: "name", label: "Name A–Z" },
  { key: "tickets", label: "Most open tickets" },
  { key: "sites", label: "Most sites" },
];
import { Switch } from "@/components/ui/switch";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { EDIT_ACCOUNT_EVENT, LOG_ACTIVITY_EVENT } from "@/lib/crm";
import { Textarea } from "@/components/ui/textarea";
import { shortWhen } from "@/lib/aftersales-model";
import { cn, formatDate, codeAndName } from "@/lib/utils";
import type { AsContact, AsCustomer, AsLookups, AsSite, ProjectOption, TicketRow } from "@/types/aftersales";
import { NewTicketButton } from "./new-ticket-dialog";
import { WarrantyBadge } from "./pills";
import { TicketList } from "./ticket-list";

// ---------------------------------------------------------------------------
// Dialogs
// ---------------------------------------------------------------------------

function CustomerDialog({ customer, onClose }: { customer: AsCustomer | null; onClose: (id?: string) => void }) {
  const router = useRouter();
  const [f, setF] = useState({
    name: customer?.name ?? "",
    kind: customer?.kind ?? ("company" as "company" | "person"),
    phone: customer?.phone ?? "",
    address: customer?.address ?? "",
    notes: customer?.notes ?? "",
  });
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent title={customer ? "Edit client" : "New client"} className="max-w-lg">
        <form
          className="grid gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            const res = await saveCustomer(customer?.id ?? null, f);
            setBusy(false);
            if (!res.ok) return void toast.error(res.error);
            toast.success("Saved");
            router.refresh();
            onClose(res.data!.id);
          }}
        >
          <div className="flex gap-2" role="group" aria-label="Type of client">
            {(["company", "person"] as const).map((k) => (
              <Button key={k} type="button" size="sm" variant={f.kind === k ? "default" : "outline"} onClick={() => setF({ ...f, kind: k })}>
                {k === "company" ? "Company" : "Private person"}
              </Button>
            ))}
          </div>
          <label className="grid gap-1 text-sm font-medium">
            Name
            <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={160} required />
          </label>
          <label className="grid gap-1 text-sm font-medium">
            Phone
            <Input type="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} maxLength={40} />
          </label>
          <label className="grid gap-1 text-sm font-medium">
            Address
            <Input value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} maxLength={300} />
          </label>
          <label className="grid gap-1 text-sm font-medium">
            Notes
            <Textarea value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} rows={3} maxLength={4000} />
          </label>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => onClose()} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || !f.name.trim()}>
              {busy && <Loader2 className="animate-spin" aria-hidden />} Save
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ContactDialog({ customerId, contact, onClose }: { customerId: string; contact: AsContact | null; onClose: () => void }) {
  const router = useRouter();
  const [f, setF] = useState({ name: contact?.name ?? "", email: contact?.email ?? "", phone: contact?.phone ?? "" });
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent title={contact ? "Edit contact" : "New contact"} description="Emails from this address will be matched to this client.">
        <form
          className="grid gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            const res = await saveContact(contact?.id ?? null, { customer_id: customerId, ...f });
            setBusy(false);
            if (!res.ok) return void toast.error(res.error);
            toast.success("Saved");
            router.refresh();
            onClose();
          }}
        >
          <label className="grid gap-1 text-sm font-medium">
            Name
            <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={160} />
          </label>
          <label className="grid gap-1 text-sm font-medium">
            Email
            <Input type="email" inputMode="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} maxLength={254} />
          </label>
          <label className="grid gap-1 text-sm font-medium">
            Phone
            <Input type="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} maxLength={40} />
          </label>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || !(f.name.trim() || f.email.trim() || f.phone.trim())}>
              {busy && <Loader2 className="animate-spin" aria-hidden />} Save
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const projectLabel = (p: ProjectOption) => codeAndName(p.name, p.code);

function SiteDialog({ customerId, site, projects, onClose }: { customerId: string; site: AsSite | null; projects: ProjectOption[]; onClose: () => void }) {
  const router = useRouter();
  const [f, setF] = useState({
    name: site?.name ?? "",
    address: site?.address ?? "",
    handover_date: site?.handover_date ?? "",
    warranty_end: site?.warranty_end ?? "",
    project_id: site?.project_id ?? "",
    notes: site?.notes ?? "",
  });
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent title={site ? "Edit site" : "New site"} description="A building or installation you look after for this customer." className="max-w-lg">
        <form
          className="grid gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            const res = await saveSite(site?.id ?? null, { customer_id: customerId, ...f, project_id: f.project_id || null });
            setBusy(false);
            if (!res.ok) return void toast.error(res.error);
            toast.success("Saved");
            router.refresh();
            onClose();
          }}
        >
          <label className="grid gap-1 text-sm font-medium">
            Name
            <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={160} required placeholder="e.g. Solair Apartments – Block B" />
          </label>
          <label className="grid gap-1 text-sm font-medium">
            Address
            <Input value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} maxLength={300} />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid min-w-0 gap-1 text-sm font-medium">
              Handed over on
              <Input type="date" value={f.handover_date} onChange={(e) => setF({ ...f, handover_date: e.target.value })} />
            </label>
            <label className="grid min-w-0 gap-1 text-sm font-medium">
              Warranty ends
              <Input type="date" value={f.warranty_end} onChange={(e) => setF({ ...f, warranty_end: e.target.value })} />
            </label>
          </div>
          <label className="grid gap-1 text-sm font-medium">
            Original project (optional)
            <NativeSelect value={f.project_id} onChange={(e) => setF({ ...f, project_id: e.target.value })}>
              <option value="">— Not one of our projects —</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {projectLabel(p)}
                </option>
              ))}
            </NativeSelect>
            <span className="text-xs font-normal text-muted-foreground">The project we built or installed it in — technicians can open its drawings and photos. Only your team sees it.</span>
          </label>
          <label className="grid gap-1 text-sm font-medium">
            Notes (systems installed, access, etc.)
            <Textarea value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} rows={3} maxLength={4000} />
          </label>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || !f.name.trim()}>
              {busy && <Loader2 className="animate-spin" aria-hidden />} Save
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Flat sold: the site moves to its new owner (database update 0070). */
function SoldDialog({ site, customers, onClose }: { site: AsSite; customers: AsCustomer[]; onClose: () => void }) {
  const router = useRouter();
  const [existing, setExisting] = useState(false);
  const [f, setF] = useState({ customer: "", name: "", kind: "person" as "person" | "company", email: "", phone: "", on: "" });
  const [busy, setBusy] = useState(false);
  const others = customers.filter((c) => c.id !== site.customer_id);
  const ready = existing ? !!f.customer : !!f.name.trim();
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent title={`Sold: ${site.name}`} description="The site moves to its new owner, with its history. Tickets stay with whoever raised them — the new owner doesn't see earlier ones, and the previous owner doesn't see new ones." className="max-w-lg">
        <form
          className="grid gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            const res = await siteSold({ site: site.id, customer: existing ? f.customer : null, name: f.name, kind: f.kind, email: f.email, phone: f.phone, on: f.on });
            setBusy(false);
            if (!res.ok) return void toast.error(res.error);
            toast.success(res.message ?? "Saved");
            onClose();
            router.push(`/clients/${res.data!.customer}`);
          }}
        >
          <div className="flex flex-wrap gap-2" role="group" aria-label="New owner">
            <Button type="button" size="sm" variant={!existing ? "default" : "outline"} onClick={() => setExisting(false)}>
              New client
            </Button>
            <Button type="button" size="sm" variant={existing ? "default" : "outline"} onClick={() => setExisting(true)}>
              Already a client
            </Button>
          </div>
          {existing ? (
            <label className="grid gap-1 text-sm font-medium">
              New owner
              <NativeSelect value={f.customer} onChange={(e) => setF({ ...f, customer: e.target.value })} required>
                <option value="">Choose…</option>
                {others.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </NativeSelect>
            </label>
          ) : (
            <>
              <div className="flex gap-2" role="group" aria-label="Type of owner">
                {(["person", "company"] as const).map((k) => (
                  <Button key={k} type="button" size="sm" variant={f.kind === k ? "secondary" : "ghost"} onClick={() => setF({ ...f, kind: k })}>
                    {k === "company" ? "Company" : "Private person"}
                  </Button>
                ))}
              </div>
              <label className="grid gap-1 text-sm font-medium">
                New owner&apos;s name
                <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={160} required placeholder="e.g. Maria Camilleri" />
              </label>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="grid min-w-0 gap-1 text-sm font-medium">
                  Email (optional)
                  <Input type="email" inputMode="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} maxLength={254} />
                </label>
                <label className="grid min-w-0 gap-1 text-sm font-medium">
                  Phone (optional)
                  <Input type="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} maxLength={40} />
                </label>
              </div>
              <p className="text-xs text-muted-foreground">With an email they can sign in to the customer portal and see their own requests.</p>
            </>
          )}
          <label className="grid gap-1 text-sm font-medium">
            Owner since (optional)
            <Input type="date" value={f.on} onChange={(e) => setF({ ...f, on: e.target.value })} />
          </label>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || !ready}>
              {busy && <Loader2 className="animate-spin" aria-hidden />} Move to new owner
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Customer portal: where contacts sign in, and whether they all see the company's tickets. */
function PortalCard({ customer, contacts }: { customer: AsCustomer; contacts: AsContact[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const withEmail = contacts.filter((c) => c.email).length;
  // The full address only exists in the browser (the server shows /portal until then).
  const address = useSyncExternalStore(
    () => () => {},
    () => `${window.location.origin}/portal`,
    () => "/portal",
  );
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Globe className="size-5 text-primary" aria-hidden /> Customer portal
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3 text-sm">
        <p className="text-muted-foreground">
          Contacts sign in with their email address (no password) to see their requests, reply and add photos. {withEmail === 0 ? "Add a contact with an email address first." : `${withEmail} ${withEmail === 1 ? "contact" : "contacts"} can sign in.`}
        </p>
        <div className="flex min-w-0 items-center gap-2">
          <code className="min-w-0 flex-1 truncate rounded-lg bg-muted p-2 text-xs">{address}</code>
          <Button size="icon" variant="outline" aria-label="Copy the portal address" onClick={() => navigator.clipboard.writeText(address).then(() => toast.success("Copied"))}>
            <Copy aria-hidden />
          </Button>
        </div>
        <label className="flex min-h-11 items-center justify-between gap-3">
          <span>
            <span className="block font-medium">Everyone at {customer.name} sees all its requests</span>
            <span className="block text-xs text-muted-foreground">Off: each contact sees only their own.</span>
          </span>
          <Switch
            checked={!!customer.portal_shared}
            disabled={busy}
            aria-label="Share requests with everyone at this client"
            onCheckedChange={async (v) => {
              setBusy(true);
              const res = await setPortalShared(customer.id, v);
              setBusy(false);
              if (!res.ok) return void toast.error(res.error);
              toast.success(v ? "Shared with everyone at this client" : "Each contact sees only their own");
              router.refresh();
            }}
          />
        </label>
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Customers list
// ---------------------------------------------------------------------------

const CUSTOMER_COLS = "@[56rem]:grid @[56rem]:grid-cols-[1.25rem_minmax(0,2fr)_minmax(0,1.5fr)_minmax(0,1.5fr)_8.5rem] @[56rem]:gap-4";

/** CRM (database update 0076): the account type, a status other than active, and the tags — one short line. */
const TYPE_LABEL: Record<string, string> = { client: "Client", prospect: "Prospect", authority: "Public authority", developer: "Developer", contractor: "Contractor", supplier: "Supplier", partner: "Partner / JV" };
function crmLine(c: AsCustomer) {
  const parts = [c.account_type ? TYPE_LABEL[c.account_type] : null, c.status && c.status !== "active" ? c.status.replace(/^./, (x) => x.toUpperCase()) : null, ...(c.tags ?? []).slice(0, 3).map((t) => `#${t}`)];
  return parts.filter(Boolean).join(" · ");
}

const CRM_COLS = "@[56rem]:grid @[56rem]:grid-cols-[1.25rem_minmax(0,2fr)_minmax(0,1.25fr)_minmax(0,1.25fr)_minmax(0,1.75fr)_8.5rem] @[56rem]:gap-4";

export function CustomersView({ lookups, projectCounts = {}, openCounts, nextVisits = {}, today, openNew = false, aftersales = true, crm }: { lookups: AsLookups; projectCounts?: Record<string, number>; openCounts: Record<string, number>; /** Each client's next booked visit (ISO start). */ nextVisits?: Record<string, string>; today: string; /** Opened from + Create → Customer (?new=1). */ openNew?: boolean; /** CRM without Aftersales: no ticket or visit columns. */ aftersales?: boolean; /** 24E (CRM): owners, next actions and possible duplicates. */ crm?: ClientCrm }) {
  const router = useRouter();
  // Search and sort in the address (shareable).
  const [params, setUrl] = useUrlState();
  const q = params.get("q") ?? "";
  const search = useSearchText(q, (v) => setUrl({ q: v }));
  const sort = pick(CUSTOMER_SORTS, params.get("sort"), "name");
  const filters = CLIENT_FILTERS.filter((f) => (f.key !== "open_tickets" || aftersales) && (!f.crm || !!crm));
  const rawFilter = params.get("filter");
  const filter: ClientFilter | null = filters.some((f) => f.key === rawFilter) ? (rawFilter as ClientFilter) : null;
  const chips = [
    ...(q ? [{ key: "q", label: `“${q}”`, onRemove: search.clear }] : []),
    ...(filter ? [{ key: "filter", label: filters.find((f) => f.key === filter)!.label, onRemove: () => setUrl({ filter: null }) }] : []),
    ...sortChip(CUSTOMER_SORTS, sort, "name", () => setUrl({ sort: null })),
  ];
  const COLS = crm ? CRM_COLS : CUSTOMER_COLS;
  const [adding, setAdding] = useState(openNew);
  // Drop ?new=1 from the address so going back or refreshing doesn't open it again.
  useEffect(() => {
    if (!openNew) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("new");
    window.history.replaceState(null, "", `${url.pathname}${url.search}`);
  }, [openNew]);
  // Plain computation (the React Compiler memoises it).
  const matched = (() => {
    const w = search.text.trim().toLowerCase();
    const base = filter ? lookups.customers.filter((c) => clientMatches(filter, c, lookups, openCounts, crm)) : lookups.customers;
    if (!w) return base;
    const viaContact = new Set(lookups.contacts.filter((c) => c.name.toLowerCase().includes(w) || (c.email ?? "").toLowerCase().includes(w) || (c.phone ?? "").includes(w)).map((c) => c.customer_id));
    const viaSite = new Set(lookups.sites.filter((s) => s.name.toLowerCase().includes(w) || (s.address ?? "").toLowerCase().includes(w)).map((s) => s.customer_id));
    return base.filter((c) => c.name.toLowerCase().includes(w) || viaContact.has(c.id) || viaSite.has(c.id));
  })();
  const shown = (() => {
    if (sort === "name") return matched;
    const n = (id: string) => (sort === "tickets" ? (openCounts[id] ?? 0) : lookups.sites.filter((s) => s.customer_id === id).length);
    return [...matched].sort((a, b) => n(b.id) - n(a.id) || a.name.localeCompare(b.name));
  })();

  return (
    <div className="grid gap-4">
      <div className="flex justify-end">
        <Button onClick={() => setAdding(true)}>
          <Plus aria-hidden /> New client
        </Button>
      </div>
      <FilterBar
        activeCount={chips.length}
        search={
          <SearchBox value={search.text} onChange={search.change} onBlur={search.flush} onClear={search.clear} placeholder="Search clients" title="Client, contact, email or site" label="Find a client" />
        }
      >
        <SortSelect value={sort} options={aftersales ? CUSTOMER_SORTS : CUSTOMER_SORTS.filter((o) => o.key !== "tickets")} onChange={(k) => setUrl({ sort: k === "name" ? null : k })} />
      </FilterBar>
      {filters.length > 0 && (
        <FilterChips
          label="Show clients"
          clearable
          options={filters.map((f) => ({ value: f.key, label: `${f.label} (${lookups.customers.filter((c) => clientMatches(f.key, c, lookups, openCounts, crm)).length})` }))}
          value={filter}
          onChange={(v) => setUrl({ filter: v })}
        />
      )}
      <ActiveFilters
        count={shown.length}
        noun={shown.length === 1 ? "client" : "clients"}
        chips={chips}
        onClearAll={() => {
          search.reset();
          setUrl({ q: null, sort: null, filter: null });
        }}
      />
      {shown.length ? (
        // Phones: name with one line of details. Computers with room: columns (Customer · Projects & sites · Contacts · Open tickets).
        <div className="@container">
        <ul className="grid divide-y overflow-hidden rounded-xl border bg-card">
          <li aria-hidden className="hidden items-center bg-muted/60 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground @[56rem]:flex">
            <span className={cn(COLS, "flex-1")}>
              <span />
              <span>Client</span>
              <span>Projects &amp; sites</span>
              <span>Contacts</span>
              {crm && <span>Owner · next action</span>}
              <span>{aftersales && "Next visit"}</span>
            </span>
            <span className="w-28 shrink-0 text-right">{aftersales && "Open tickets"}</span>
          </li>
          {shown.map((c) => {
            const sites = lookups.sites.filter((s) => s.customer_id === c.id);
            const contacts = lookups.contacts.filter((k) => k.customer_id === c.id);
            const underWarranty = sites.filter((s) => s.warranty_end && s.warranty_end >= today).length;
            const projects = projectCounts[c.id] ? `${projectCounts[c.id]} ${projectCounts[c.id] === 1 ? "project" : "projects"}` : null;
            const siteText = `${sites.length} ${sites.length === 1 ? "site" : "sites"}${underWarranty ? ` (${underWarranty} under warranty)` : ""}`;
            const contactText = contacts.length ? contacts.map((k) => k.name || k.email).join(", ") : null;
            const owner = crm ? (c.owner_id ? (crm.owners[c.owner_id] ?? "—") : null) : undefined;
            const next = crm?.next[c.id];
            const dup = crm?.duplicates[c.id];
            const ownerText = crm ? `${owner ? `Owner ${owner}` : "No owner"}${next ? ` · ${next.subject} — ${shortWhen(next.due_at, today)}` : ""}` : null;
            return (
              <li key={c.id} className="flex items-center hover:bg-accent/50" data-client-row={c.id}>
                <Link href={`/clients/${c.id}`} className={cn("flex min-w-0 flex-1 items-center gap-3 p-3 md:px-4", COLS)}>
                  {c.kind === "company" ? <Building2 className="size-5 shrink-0 text-muted-foreground" aria-hidden /> : <UserRound className="size-5 shrink-0 text-muted-foreground" aria-hidden />}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{c.name}</span>
                    {crmLine(c) && (
                      <span className="block truncate text-xs text-muted-foreground" data-crm-line>
                        {crmLine(c)}
                      </span>
                    )}
                    <span className="block truncate text-xs text-muted-foreground @[56rem]:hidden">{[projects, siteText, contactText].filter(Boolean).join(" · ")}</span>
                    {ownerText && (
                      <span className={cn("block truncate text-xs @[56rem]:hidden", owner ? "text-muted-foreground" : "text-amber-800 dark:text-amber-300")} data-client-owner>
                        {ownerText}
                      </span>
                    )}
                    {dup && (
                      <span className="mt-0.5 block text-xs font-medium text-amber-800 dark:text-amber-300" data-client-dup>
                        Possible duplicate of {dup.name}
                        {dup.reasons ? ` (${dup.reasons})` : ""}
                      </span>
                    )}
                    {nextVisits[c.id] && (
                      <span className="flex items-center gap-1 text-xs text-foreground @[56rem]:hidden" data-next-visit>
                        <CalendarClock className="size-3.5" aria-hidden /> Next visit {shortWhen(nextVisits[c.id], today)}
                      </span>
                    )}
                  </span>
                  <span className="hidden min-w-0 truncate text-sm text-muted-foreground @[56rem]:block">{[projects, siteText].filter(Boolean).join(" · ")}</span>
                  <span className="hidden min-w-0 truncate text-sm text-muted-foreground @[56rem]:block" title={contactText ?? undefined}>{contactText ?? "—"}</span>
                  {crm && (
                    <span className={cn("hidden min-w-0 text-sm @[56rem]:grid", !owner && "text-amber-800 dark:text-amber-300")} data-client-owner-col>
                      <span className="truncate">{owner ? owner : "No owner"}</span>
                      <span className="truncate text-muted-foreground">{next ? `${next.subject} — ${shortWhen(next.due_at, today)}` : "No next action"}</span>
                    </span>
                  )}
                  <span className="hidden min-w-0 truncate text-sm @[56rem]:block" data-next-visit-col>
                    {nextVisits[c.id] ? <span className="text-foreground">{shortWhen(nextVisits[c.id], today)}</span> : <span className="text-muted-foreground">—</span>}
                  </span>
                </Link>
                {/* The client's work queue: its open tickets in Aftersales. */}
                <span className="w-28 shrink-0 pr-3 text-right md:pr-4">
                  {openCounts[c.id] ? (
                    <Link href={`/aftersales?customer=${c.id}`} className="inline-flex h-11 items-center justify-end" title={`Open tickets for ${c.name}`} data-client-queue>
                      <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary hover:bg-primary/20">{openCounts[c.id]} open</span>
                    </Link>
                  ) : null}
                </span>
              </li>
            );
          })}
        </ul>
        </div>
      ) : (
        <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">{q ? `No client matches “${q}”.` : "No clients yet. They're added from tickets, or press New client."}</p>
      )}
      {adding && (
        <CustomerDialog
          customer={null}
          onClose={(id) => {
            setAdding(false);
            if (id) router.push(`/clients/${id}`);
          }}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// One customer
// ---------------------------------------------------------------------------

export function CustomerDetail({
  customer,
  lookups,
  tickets,
  projects,
  isManager,
  canSell = false,
  logo,
  today,
  nowMs,
  openNewTicket = false,
  aftersales = true,
  crm,
  contactExtra,
  siteExtra,
  crmActions,
}: {
  customer: AsCustomer;
  lookups: AsLookups;
  tickets: TicketRow[];
  /** Every project by name (database update 0070). */
  projects: ProjectOption[];
  isManager: boolean;
  /** Technicians and managers: "Flat sold". */
  canSell?: boolean;
  /** The logo shown on its projects' client links and exports (managers). */
  logo?: React.ReactNode;
  today: string;
  nowMs: number;
  /** Opened from + Create → Ticket on this customer's page (?new=1). */
  openNewTicket?: boolean;
  /** Can use Aftersales: tickets, the portal and New ticket. CRM users without it see the client, contacts, sites and timeline. */
  aftersales?: boolean;
  /** CRM (database update 0076): account details, next action and the timeline, under the header. */
  crm?: React.ReactNode;
  /** CRM: a contact's role, title, flags and consent (and its edit button). */
  contactExtra?: (c: AsContact) => React.ReactNode;
  /** CRM: a site's own contacts. */
  siteExtra?: (s: AsSite) => React.ReactNode;
  /** 24E (CRM): + Follow-up and + Opportunity first, and the account details in the one Edit menu. */
  crmActions?: { canEdit: boolean; followUpHref: string; opportunityHref?: string };
}) {
  const router = useRouter();
  const { confirm, dialog } = useConfirm();
  const [editing, setEditing] = useState(false);
  const [contact, setContact] = useState<AsContact | null | "new">(null);
  const [site, setSite] = useState<AsSite | null | "new">(null);
  const [sold, setSold] = useState<AsSite | null>(null);
  const contacts = lookups.contacts.filter((c) => c.customer_id === customer.id);
  const sites = lookups.sites.filter((s) => s.customer_id === customer.id);
  const theirProjects = customer.client_id ? projects.filter((p) => p.client_id === customer.client_id) : [];
  const projectOf = (id: string | null) => projects.find((p) => p.id === id);
  const customerName = (id: string | null | undefined) => lookups.customers.find((c) => c.id === id)?.name;

  return (
    <div className="grid gap-4">
      {dialog}
      <Link href="/clients" className="inline-flex h-11 items-center gap-1 justify-self-start text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> Clients & sites
      </Link>
      <header className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm text-muted-foreground">{customer.kind === "company" ? "Company" : "Private person"}</p>
          <h1 className="break-words text-2xl font-bold tracking-tight">{customer.name}</h1>
          <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
            {customer.phone && (
              <a href={`tel:${customer.phone}`} className="inline-flex min-h-9 items-center gap-1 text-primary hover:underline">
                <Phone className="size-4" aria-hidden /> {customer.phone}
              </a>
            )}
            {customer.address && (
              <span className="inline-flex min-h-9 items-center gap-1">
                <MapPin className="size-4" aria-hidden /> {customer.address}
              </span>
            )}
          </p>
          {customer.notes && <p className="mt-2 whitespace-pre-wrap text-sm">{customer.notes}</p>}
        </div>
        <div className="flex flex-wrap gap-2" data-client-actions>
          {crmActions?.canEdit && (
            <Button
              data-client-follow-up
              onClick={() => {
                window.dispatchEvent(new CustomEvent(LOG_ACTIVITY_EVENT, { detail: "follow_up" }));
                document.getElementById("timeline")?.scrollIntoView({ behavior: "smooth", block: "start" });
              }}
            >
              <Plus aria-hidden /> Follow-up
            </Button>
          )}
          {crmActions?.canEdit && crmActions.opportunityHref && (
            <Button asChild data-client-opportunity>
              <Link href={crmActions.opportunityHref}>
                <Plus aria-hidden /> Opportunity
              </Link>
            </Button>
          )}
          {aftersales && <NewTicketButton lookups={lookups} presetCustomer={{ id: customer.id, name: customer.name }} openOnLoad={openNewTicket} variant={crmActions?.canEdit ? "outline" : "default"} />}
          {crmActions?.canEdit ? (
            // One Edit: the client's name and details, or its CRM account (type, owner, tags…).
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" data-client-edit>
                  <Pencil aria-hidden /> Edit
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => setEditing(true)}>Name, phone &amp; address</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => window.dispatchEvent(new Event(EDIT_ACCOUNT_EVENT))}>Account: type, owner, tags…</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <Button variant="outline" onClick={() => setEditing(true)} data-client-edit>
              <Pencil aria-hidden /> Edit
            </Button>
          )}
        </div>
      </header>

      {crm}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex-row items-center justify-between gap-2">
            <CardTitle className="text-base">Sites & installations</CardTitle>
            <Button size="sm" variant="outline" onClick={() => setSite("new")}>
              <Plus aria-hidden /> Add site
            </Button>
          </CardHeader>
          <CardContent className="grid gap-2">
            {sites.map((s) => (
              <div key={s.id} className="grid gap-1 rounded-xl border p-3">
                <div className="flex items-start gap-2">
                  <span className="min-w-0 flex-1">
                    <span className="block break-words font-medium">{s.name}</span>
                    {s.address && <span className="block text-sm text-muted-foreground">{s.address}</span>}
                  </span>
                  <Button variant="ghost" size="icon" aria-label={`Edit ${s.name}`} onClick={() => setSite(s)}>
                    <Pencil aria-hidden />
                  </Button>
                  {isManager && (
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Delete ${s.name}`}
                      onClick={async () => {
                        if (!(await confirm(`Delete the site “${s.name}”?`, { body: "Its tickets stay, without a site." }))) return;
                        const res = await deleteSite(s.id);
                        if (!res.ok) return void toast.error(res.error);
                        router.refresh();
                      }}
                    >
                      <Trash2 aria-hidden />
                    </Button>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <WarrantyBadge end={s.warranty_end} today={today} />
                  {s.handover_date && <span>Handed over {formatDate(s.handover_date)}</span>}
                  {s.owner_since && (
                    <span>
                      Owner since {formatDate(s.owner_since)}
                      {customerName(s.previous_customer_id) ? ` (before: ${customerName(s.previous_customer_id)})` : ""}
                    </span>
                  )}
                </div>
                {s.project_id && (
                  <Link href={`/projects/${s.project_id}/board`} className="inline-flex min-h-9 items-center gap-1 justify-self-start text-sm text-primary hover:underline">
                    <FolderKanban className="size-4" aria-hidden /> Original project: {projectOf(s.project_id) ? projectLabel(projectOf(s.project_id)!) : "open"}
                  </Link>
                )}
                {canSell && (
                  <Button variant="ghost" size="sm" className="justify-self-start text-muted-foreground" onClick={() => setSold(s)}>
                    <KeyRound aria-hidden /> Sold — new owner
                  </Button>
                )}
                {s.notes && <p className="whitespace-pre-wrap text-sm">{s.notes}</p>}
                {siteExtra?.(s)}
              </div>
            ))}
            {!sites.length && <p className="text-sm text-muted-foreground">No sites yet. Add the buildings or installations you look after, with their warranty end date.</p>}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between gap-2">
            <CardTitle className="text-base">Contacts</CardTitle>
            <Button size="sm" variant="outline" onClick={() => setContact("new")}>
              <Plus aria-hidden /> Add contact
            </Button>
          </CardHeader>
          <CardContent className="grid gap-2">
            {contacts.map((c) => (
              <div key={c.id} className="flex items-start gap-2 rounded-xl border p-3">
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{c.name || "—"}</span>
                  {c.email && (
                    <a href={`mailto:${c.email}`} className={cn("flex min-h-9 items-center gap-1 break-all text-sm text-primary hover:underline")}>
                      <Mail className="size-4 shrink-0" aria-hidden /> {c.email}
                    </a>
                  )}
                  {c.phone && (
                    <a href={`tel:${c.phone}`} className="flex min-h-9 items-center gap-1 text-sm text-primary hover:underline">
                      <Phone className="size-4 shrink-0" aria-hidden /> {c.phone}
                    </a>
                  )}
                  {!c.email && !c.phone && (
                    <button type="button" onClick={() => setContact(c)} className="flex min-h-11 items-center text-left text-sm font-medium text-amber-800 underline-offset-2 hover:underline dark:text-amber-300" data-contact-missing>
                      No email or phone — add one
                    </button>
                  )}
                  {contactExtra?.(c)}
                </span>
                <Button variant="ghost" size="icon" aria-label={`Edit ${c.name || c.email}`} onClick={() => setContact(c)}>
                  <Pencil aria-hidden />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Remove ${c.name || c.email}`}
                  onClick={async () => {
                    if (!(await confirm(`Remove ${c.name || c.email}?`, { body: "Their tickets stay with this client." }))) return;
                    const res = await deleteContact(c.id);
                    if (!res.ok) return void toast.error(res.error);
                    router.refresh();
                  }}
                >
                  <Trash2 aria-hidden />
                </Button>
              </div>
            ))}
            {!contacts.length && <p className="text-sm text-muted-foreground">No contacts yet. Add the people who email you, so their emails find this customer.</p>}
          </CardContent>
        </Card>
      </div>

      {theirProjects.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <FolderKanban className="size-5 text-primary" aria-hidden /> Projects
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2">
            {theirProjects.map((p) => (
              <Link key={p.id} href={`/projects/${p.id}/board`} className="flex min-h-11 items-center gap-2 rounded-xl border px-3 py-2 hover:bg-accent/50">
                <span className="min-w-0 flex-1 truncate font-medium">{projectLabel(p)}</span>
                <span className="shrink-0 text-xs text-muted-foreground capitalize">{p.status.replace(/_/g, " ")}</span>
              </Link>
            ))}
          </CardContent>
        </Card>
      )}

      {aftersales && (
        <section className="grid gap-2">
          <h2 className="text-base font-semibold">Tickets ({tickets.length})</h2>
          <TicketList tickets={tickets} empty="No tickets for this client yet." nowMs={nowMs} />
        </section>
      )}

      {/* 24E: the settings you rarely need — logo, the client portal, delete — together at the end. */}
      {(logo || aftersales || isManager) && (
        <details className="group rounded-xl border bg-card" data-client-settings>
          <summary className="flex min-h-12 cursor-pointer items-center gap-2 px-4 text-sm font-medium [&::-webkit-details-marker]:hidden">
            Settings — {[logo && "logo", aftersales && "client portal", isManager && "delete"].filter(Boolean).join(", ")}
          </summary>
          <div className="grid gap-4 border-t p-4">
            {logo}
            {aftersales && <PortalCard customer={customer} contacts={contacts} />}
            {isManager && (
        <Button
          variant="ghost"
          className="justify-self-start text-destructive"
          onClick={async () => {
            if (!(await confirm(`Delete ${customer.name}?`, { body: "Their contacts and sites are deleted. Their tickets stay, without a client.", typeToConfirm: customer.name }))) return;
            const res = await deleteCustomer(customer.id);
            if (!res.ok) return void toast.error(res.error);
            toast.success("Client deleted");
            router.push("/clients");
          }}
        >
          <Trash2 aria-hidden /> Delete client
        </Button>
            )}
          </div>
        </details>
      )}

      {editing && <CustomerDialog customer={customer} onClose={() => setEditing(false)} />}
      {sold && <SoldDialog site={sold} customers={lookups.customers} onClose={() => setSold(null)} />}
      {contact && <ContactDialog customerId={customer.id} contact={contact === "new" ? null : contact} onClose={() => setContact(null)} />}
      {site && <SiteDialog customerId={customer.id} site={site === "new" ? null : site} projects={projects} onClose={() => setSite(null)} />}
    </div>
  );
}
