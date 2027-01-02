"use client";

import { Building2, CalendarClock, Check, Globe, Loader2, Mail, Pencil, Plus, RotateCcw, Smartphone, Tag, Trash2, UserRound, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { addActivity, addSiteContact, deleteActivity, removeSiteContact, saveAccount, saveContactCrm, setFollowUpDone } from "@/app/(app)/crm/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useConfirm } from "@/components/ui/confirm";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { FilterChips } from "@/components/ui/filter-chips";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import {
  ACCOUNT_SOURCES,
  ACCOUNT_STATUSES,
  ACCOUNT_TYPES,
  ACTIVITY_KINDS,
  CHANNELS,
  CONSENT_SOURCES,
  CONTACT_ROLES,
  EDIT_ACCOUNT_EVENT,
  LOG_ACTIVITY_EVENT,
  SITE_CONTACT_ROLES,
  TIMELINE_FILTERS,
  TIMELINE_KINDS,
  followUpGroup,
  inFilter,
  isoToMaltaLocal,
  maltaWhen,
  nextAction,
  type ActivityKind,
  type FollowUp,
  type TimelineEntry,
} from "@/lib/crm";
import { cn } from "@/lib/utils";
import type { AsContact, AsSite } from "@/types/aftersales";

type Level = "viewer" | "agent" | "manager";
type Person = { id: string; name: string };
export type CrmAccountView = {
  id: string;
  name: string;
  account_type: string | null;
  status: string;
  owner_id: string | null;
  tags: string[];
  source: string | null;
  parent_id: string | null;
  vat_no: string | null;
  email: string | null;
  website: string | null;
};
export type CrmContactView = {
  id: string;
  job_title: string | null;
  role: string | null;
  mobile: string | null;
  is_primary: boolean;
  is_billing: boolean;
  preferred_channel: string | null;
  marketing_consent: boolean;
  consent_at: string | null;
  consent_source: string | null;
};
export type SiteContactView = { site_id: string; contact_id: string; role: string; note: string | null };

const label = (list: readonly { value: string; label: string }[], v: string | null | undefined) => list.find((o) => o.value === v)?.label ?? null;
const tone = (kind: string) =>
  kind === "follow_up" ? "bg-warning/20 text-foreground" : ["note", "call", "email", "meeting", "site_visit"].includes(kind) ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground";

// ------------------------------------------------------------------ Account details
export function AccountCard({
  account,
  parent,
  groupCompanies: children,
  people,
  customers,
  canEdit,
  headerEdit = false,
}: {
  /** The page's Edit menu opens the editor (no second Edit button here). */
  headerEdit?: boolean;
  account: CrmAccountView;
  parent: { id: string; name: string } | null;
  groupCompanies: { id: string; name: string }[];
  people: Person[];
  customers: { id: string; name: string }[];
  canEdit: boolean;
}) {
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    if (!canEdit) return;
    const open = () => setEditing(true);
    window.addEventListener(EDIT_ACCOUNT_EVENT, open);
    return () => window.removeEventListener(EDIT_ACCOUNT_EVENT, open);
  }, [canEdit]);
  const owner = people.find((p) => p.id === account.owner_id)?.name;
  const rows: [string, React.ReactNode][] = [
    ["Type", label(ACCOUNT_TYPES, account.account_type) ?? <span className="text-muted-foreground">Not set</span>],
    ["Status", label(ACCOUNT_STATUSES, account.status)],
    ["Owner", owner ?? <span className="text-muted-foreground">Nobody yet</span>],
    ["Came from", label(ACCOUNT_SOURCES, account.source) ?? <span className="text-muted-foreground">—</span>],
  ];
  return (
    <Card data-crm-account>
      <CardHeader className="flex-row items-center justify-between gap-2">
        <CardTitle className="flex items-center gap-2 text-base">
          <Building2 className="size-5 text-primary" aria-hidden /> Account
        </CardTitle>
        {canEdit && !headerEdit && (
          <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
            <Pencil aria-hidden /> Edit
          </Button>
        )}
      </CardHeader>
      <CardContent className="grid gap-3">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-4">
          {rows.map(([k, v]) => (
            <div key={k} className="min-w-0">
              <dt className="text-xs text-muted-foreground">{k}</dt>
              <dd className="break-words font-medium">{v}</dd>
            </div>
          ))}
        </dl>
        {(account.tags.length > 0 || account.vat_no || account.email || account.website) && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
            {account.tags.map((t) => (
              <Badge key={t} variant="secondary">
                <Tag className="mr-1 size-3" aria-hidden /> {t}
              </Badge>
            ))}
            {account.vat_no && <span className="text-muted-foreground">VAT {account.vat_no}</span>}
            {account.email && (
              <a href={`mailto:${account.email}`} className="inline-flex min-h-9 items-center gap-1 break-all text-primary hover:underline">
                <Mail className="size-4" aria-hidden /> {account.email}
              </a>
            )}
            {account.website && (
              <a href={/^https?:\/\//.test(account.website) ? account.website : `https://${account.website}`} target="_blank" rel="noreferrer" className="inline-flex min-h-9 items-center gap-1 break-all text-primary hover:underline">
                <Globe className="size-4" aria-hidden /> {account.website}
              </a>
            )}
          </div>
        )}
        {(parent || children.length > 0) && (
          <p className="text-sm">
            {parent && (
              <>
                Part of{" "}
                <Link href={`/clients/${parent.id}`} className="font-medium text-primary hover:underline">
                  {parent.name}
                </Link>
                {children.length ? ". " : ""}
              </>
            )}
            {children.length > 0 && (
              <>
                Group companies:{" "}
                {children.map((c, i) => (
                  <span key={c.id}>
                    {i ? ", " : ""}
                    <Link href={`/clients/${c.id}`} className="font-medium text-primary hover:underline">
                      {c.name}
                    </Link>
                  </span>
                ))}
              </>
            )}
          </p>
        )}
      </CardContent>
      {editing && <AccountDialog account={account} people={people} customers={customers} onClose={() => setEditing(false)} />}
    </Card>
  );
}

function AccountDialog({ account, people, customers, onClose }: { account: CrmAccountView; people: Person[]; customers: { id: string; name: string }[]; onClose: () => void }) {
  const router = useRouter();
  const [f, setF] = useState({
    account_type: account.account_type ?? "",
    status: account.status,
    owner_id: account.owner_id ?? "",
    tags: account.tags.join(", "),
    source: account.source ?? "",
    parent_id: account.parent_id ?? "",
    vat_no: account.vat_no ?? "",
    email: account.email ?? "",
    website: account.website ?? "",
  });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent title="Account details" description="Who they are to Orion, who looks after them, and where they came from.">
        <form
          className="grid gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            const res = await saveAccount({ id: account.id, ...f });
            setBusy(false);
            if (!res.ok) return void toast.error(res.error);
            toast.success("Saved");
            router.refresh();
            onClose();
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1 text-sm font-medium">
              Type
              <NativeSelect value={f.account_type} onChange={set("account_type")}>
                <option value="">Not set</option>
                {ACCOUNT_TYPES.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </NativeSelect>
            </label>
            <label className="grid gap-1 text-sm font-medium">
              Status
              <NativeSelect value={f.status} onChange={set("status")}>
                {ACCOUNT_STATUSES.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </NativeSelect>
            </label>
            <label className="grid gap-1 text-sm font-medium">
              Owner
              <NativeSelect value={f.owner_id} onChange={set("owner_id")}>
                <option value="">Nobody yet</option>
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </NativeSelect>
            </label>
            <label className="grid gap-1 text-sm font-medium">
              Came from
              <NativeSelect value={f.source} onChange={set("source")}>
                <option value="">Not known</option>
                {ACCOUNT_SOURCES.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </NativeSelect>
            </label>
          </div>
          <label className="grid gap-1 text-sm font-medium">
            Part of (group or parent company)
            <NativeSelect value={f.parent_id} onChange={set("parent_id")}>
              <option value="">None</option>
              {customers
                .filter((c) => c.id !== account.id)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </NativeSelect>
          </label>
          <label className="grid gap-1 text-sm font-medium">
            Tags
            <Input value={f.tags} onChange={set("tags")} placeholder="e.g. VIP, Sliema, hotel" maxLength={900} />
            <span className="text-xs font-normal text-muted-foreground">Separate with commas. Up to 20.</span>
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1 text-sm font-medium">
              VAT number
              <Input value={f.vat_no} onChange={set("vat_no")} maxLength={40} placeholder="MT12345678" />
            </label>
            <label className="grid gap-1 text-sm font-medium">
              General email
              <Input type="email" inputMode="email" value={f.email} onChange={set("email")} maxLength={254} placeholder="info@…" />
            </label>
          </div>
          <label className="grid gap-1 text-sm font-medium">
            Website
            <Input value={f.website} onChange={set("website")} maxLength={200} placeholder="www.…" />
          </label>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy && <Loader2 className="animate-spin" aria-hidden />} Save
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ------------------------------------------------------------------ Next action and the timeline
export function TimelineCard({
  customerId,
  timeline,
  openFollowUps,
  contacts,
  sites,
  people,
  me,
  level,
  nowMs,
  openLog,
  headerActions = false,
  pipeline = false,
}: {
  customerId: string;
  timeline: TimelineEntry[];
  openFollowUps: FollowUp[];
  contacts: AsContact[];
  sites: AsSite[];
  people: Person[];
  me: string;
  level: Level;
  nowMs: number;
  /** ?log=follow_up (from + Create → Follow-up): open that form straight away. */
  openLog?: ActivityKind | null;
  /** The page header already has + Follow-up and + Opportunity (24E): don't repeat them here. */
  headerActions?: boolean;
  pipeline?: boolean;
}) {
  const router = useRouter();
  const { confirm, dialog } = useConfirm();
  const [filter, setFilter] = useState<string>("all");
  const [adding, setAdding] = useState<ActivityKind | null>(openLog ?? null);
  const canEdit = level !== "viewer";
  const next = nextAction(openFollowUps);
  const shown = useMemo(() => timeline.filter((e) => inFilter(e.kind, filter)), [timeline, filter]);
  const personName = (id: string | null) => (id === me ? "you" : (people.find((p) => p.id === id)?.name ?? "someone"));

  // The page's + Follow-up (24E) opens the form here.
  useEffect(() => {
    if (!canEdit) return;
    const open = (e: Event) => setAdding(((e as CustomEvent).detail as ActivityKind) ?? "follow_up");
    window.addEventListener(LOG_ACTIVITY_EVENT, open);
    return () => window.removeEventListener(LOG_ACTIVITY_EVENT, open);
  }, [canEdit]);
  // Drop ?log= from the address so going back or refreshing doesn't open the form again.
  useEffect(() => {
    if (!openLog) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("log");
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
  }, [openLog]);

  const done = async (id: string, isDone: boolean) => {
    const res = await setFollowUpDone({ id, done: isDone });
    if (!res.ok) return void toast.error(res.error);
    toast.success(res.message ?? "Saved");
    router.refresh();
  };

  return (
    <>
      {dialog}
      <Card data-next-action className={cn(next && followUpGroup(next.due_at, nowMs) === "overdue" && "border-destructive/40")}>
        <CardHeader className="flex-row items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <CalendarClock className="size-5 text-primary" aria-hidden /> Next action
          </CardTitle>
          {canEdit && !headerActions && (
            <span className="flex flex-wrap justify-end gap-2">
              {pipeline && (
                <Button size="sm" variant="outline" asChild>
                  <Link href={`/crm?new=1&client=${customerId}`} data-new-opportunity>
                    <Plus aria-hidden /> Opportunity
                  </Link>
                </Button>
              )}
              <Button size="sm" variant="outline" onClick={() => setAdding("follow_up")}>
                <Plus aria-hidden /> Follow-up
              </Button>
            </span>
          )}
        </CardHeader>
        <CardContent className="grid gap-2">
          {next ? (
            openFollowUps.slice(0, 3).map((f) => {
              const late = followUpGroup(f.due_at, nowMs) === "overdue";
              return (
                <div key={f.id} className="flex items-start gap-2 rounded-xl border p-3" data-follow-up={f.id}>
                  <span className="min-w-0 flex-1">
                    <span className="block break-words font-medium">{f.subject}</span>
                    <span className={cn("block text-sm", late ? "font-medium text-destructive" : "text-muted-foreground")}>
                      {late ? "Overdue · " : ""}
                      {maltaWhen(f.due_at)} · for {personName(f.assigned_to)}
                      {f.contact ? ` · ${f.contact}` : ""}
                    </span>
                  </span>
                  {canEdit && (
                    <Button size="sm" variant="outline" onClick={() => done(f.id, true)} aria-label={`Done: ${f.subject}`}>
                      <Check aria-hidden /> Done
                    </Button>
                  )}
                </div>
              );
            })
          ) : (
            <p className="text-sm text-muted-foreground">Nothing planned. Add a follow-up so this client isn&apos;t forgotten.</p>
          )}
          {openFollowUps.length > 3 && <p className="text-sm text-muted-foreground">+ {openFollowUps.length - 3} more below in the timeline.</p>}
        </CardContent>
      </Card>

      <Card id="timeline" className="scroll-mt-20" data-timeline>
        <CardHeader className="grid gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="text-base">Timeline</CardTitle>
            {canEdit && (
              <div className="flex flex-wrap gap-2">
                {ACTIVITY_KINDS.filter((k) => k.value !== "follow_up").map((k) => (
                  <Button key={k.value} size="sm" variant="outline" onClick={() => setAdding(k.value)}>
                    <Plus aria-hidden /> {k.label}
                  </Button>
                ))}
              </div>
            )}
          </div>
          <FilterChips label="Show on the timeline" options={TIMELINE_FILTERS.filter((f) => pipeline || f.key !== "opportunities").map((f) => ({ value: f.key, label: f.label }))} value={filter} onChange={(v) => setFilter(v ?? "all")} />
        </CardHeader>
        <CardContent>
          {shown.length ? (
            <ol className="grid gap-2">
              {shown.map((e) => {
                const own = ["note", "call", "email", "meeting", "site_visit", "follow_up"].includes(e.kind);
                return (
                  <li key={`${e.kind}:${e.ref}`} id={own ? `a-${e.ref}` : undefined} className="scroll-mt-24 rounded-xl border p-3" data-timeline-entry={e.kind}>
                    <div className="flex items-start gap-2">
                      <span className={cn("mt-0.5 shrink-0 rounded-full px-2 py-0.5 text-xs font-medium", tone(e.kind))}>{TIMELINE_KINDS[e.kind] ?? e.kind}</span>
                      <span className="min-w-0 flex-1">
                        {own ? (
                          <span className={cn("block break-words font-medium", e.done && "line-through opacity-70")}>{e.title}</span>
                        ) : (
                          <Link href={e.link} className="block break-words font-medium text-primary hover:underline">
                            {e.title}
                          </Link>
                        )}
                        {e.detail && <span className="block whitespace-pre-wrap break-words text-sm text-muted-foreground">{e.detail}</span>}
                        <span className="block text-xs text-muted-foreground">
                          {e.kind === "follow_up" && e.due_at ? `Due ${maltaWhen(e.due_at)} · ` : ""}
                          {maltaWhen(e.at)}
                          {e.actor ? ` · ${e.actor}` : ""}
                        </span>
                      </span>
                      {own && canEdit && e.kind === "follow_up" && (
                        <Button size="icon" variant="ghost" aria-label={e.done ? `Open again: ${e.title}` : `Done: ${e.title}`} onClick={() => done(e.ref, !e.done)}>
                          {e.done ? <RotateCcw aria-hidden /> : <Check aria-hidden />}
                        </Button>
                      )}
                      {own && canEdit && (
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label={`Delete: ${e.title}`}
                          onClick={async () => {
                            if (!(await confirm(`Delete “${e.title}”?`, { body: "It's kept in the audit log." }))) return;
                            const res = await deleteActivity(e.ref);
                            if (!res.ok) return void toast.error(res.error);
                            router.refresh();
                          }}
                        >
                          <Trash2 aria-hidden />
                        </Button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          ) : (
            <p className="text-sm text-muted-foreground">{filter === "all" ? "Nothing yet. Log a call, a note or an email — tickets, visits and projects appear here by themselves." : "Nothing of this kind yet."}</p>
          )}
        </CardContent>
      </Card>
      {adding && <ActivityDialog kind={adding} customerId={customerId} contacts={contacts} sites={sites} people={people} me={me} nowMs={nowMs} onClose={() => setAdding(null)} />}
    </>
  );
}

function ActivityDialog({ kind, customerId, contacts, sites, people, me, nowMs, onClose }: { kind: ActivityKind; customerId: string; contacts: AsContact[]; sites: AsSite[]; people: Person[]; me: string; nowMs: number; onClose: () => void }) {
  const router = useRouter();
  const follow = kind === "follow_up";
  // A follow-up defaults to tomorrow 09:00 (Malta); a call or note to now.
  const [f, setF] = useState(() => ({
    subject: "",
    body: "",
    contact_id: "",
    site_id: "",
    when: follow ? `${isoToMaltaLocal(new Date(nowMs + 86400000).toISOString()).slice(0, 10)}T09:00` : isoToMaltaLocal(new Date(nowMs).toISOString()),
    assigned_to: me,
  }));
  const [busy, setBusy] = useState(false);
  const info = ACTIVITY_KINDS.find((k) => k.value === kind)!;
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent title={info.verb} description={follow ? "Something to do for this client, with a date. It shows on Today, My Work and Follow-ups." : "It goes on this client's timeline."}>
        <form
          className="grid gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            const res = await addActivity({
              customer_id: customerId,
              kind,
              subject: f.subject,
              body: f.body,
              contact_id: f.contact_id,
              site_id: f.site_id,
              ...(follow ? { due_at: f.when, assigned_to: f.assigned_to } : { occurred_at: f.when }),
            });
            setBusy(false);
            if (!res.ok) return void toast.error(res.error);
            toast.success(res.message ?? "Saved");
            router.refresh();
            onClose();
          }}
        >
          <label className="grid gap-1 text-sm font-medium">
            {follow ? "What to do" : "About"}
            <Input value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} maxLength={200} placeholder={follow ? "e.g. Call back about the CCTV quote" : "e.g. Asked about a CCTV upgrade"} autoFocus />
          </label>
          <label className="grid gap-1 text-sm font-medium">
            Details (optional)
            <Textarea value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} maxLength={8000} rows={3} />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1 text-sm font-medium">
              {follow ? "Due (Malta time)" : "When"}
              <Input type="datetime-local" value={f.when} onChange={(e) => setF({ ...f, when: e.target.value })} required={follow} />
            </label>
            {follow && (
              <label className="grid gap-1 text-sm font-medium">
                For
                <NativeSelect value={f.assigned_to} onChange={(e) => setF({ ...f, assigned_to: e.target.value })}>
                  {people.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.id === me ? `${p.name} (you)` : p.name}
                    </option>
                  ))}
                </NativeSelect>
              </label>
            )}
          </div>
          {(contacts.length > 0 || sites.length > 0) && (
            <div className="grid gap-3 sm:grid-cols-2">
              {contacts.length > 0 && (
                <label className="grid gap-1 text-sm font-medium">
                  Contact (optional)
                  <NativeSelect value={f.contact_id} onChange={(e) => setF({ ...f, contact_id: e.target.value })}>
                    <option value="">—</option>
                    {contacts.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name || c.email}
                      </option>
                    ))}
                  </NativeSelect>
                </label>
              )}
              {sites.length > 0 && (
                <label className="grid gap-1 text-sm font-medium">
                  Site (optional)
                  <NativeSelect value={f.site_id} onChange={(e) => setF({ ...f, site_id: e.target.value })}>
                    <option value="">—</option>
                    {sites.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </NativeSelect>
                </label>
              )}
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || !f.subject.trim()}>
              {busy && <Loader2 className="animate-spin" aria-hidden />} Save
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ------------------------------------------------------------------ A contact's CRM details
export function ContactCrmInfo({ contact, crm, canEdit }: { contact: AsContact; crm: CrmContactView | undefined; canEdit: boolean }) {
  const [editing, setEditing] = useState(false);
  if (!crm) return null;
  const bits = [crm.job_title, label(CONTACT_ROLES, crm.role)].filter(Boolean).join(" · ");
  const channel = label(CHANNELS, crm.preferred_channel);
  return (
    <span className="mt-1 grid gap-1" data-contact-crm={contact.id}>
      {bits && <span className="block text-sm text-muted-foreground">{bits}</span>}
      {crm.mobile && (
        <a href={`tel:${crm.mobile}`} className="flex min-h-9 items-center gap-1 text-sm text-primary hover:underline">
          <Smartphone className="size-4 shrink-0" aria-hidden /> {crm.mobile}
        </a>
      )}
      <span className="flex flex-wrap items-center gap-1.5">
        {crm.is_primary && <Badge>Primary</Badge>}
        {crm.is_billing && <Badge variant="secondary">Billing</Badge>}
        {channel && <Badge variant="outline">Prefers {channel.toLowerCase()}</Badge>}
        {crm.marketing_consent ? <Badge variant="success">Marketing: yes</Badge> : <Badge variant="outline">Marketing: no</Badge>}
        {canEdit && (
          <Button size="sm" variant="ghost" onClick={() => setEditing(true)} aria-label={`Role and consent for ${contact.name || contact.email}`}>
            <UserRound aria-hidden /> Role & consent
          </Button>
        )}
      </span>
      {editing && <ContactCrmDialog contact={contact} crm={crm} onClose={() => setEditing(false)} />}
    </span>
  );
}

function ContactCrmDialog({ contact, crm, onClose }: { contact: AsContact; crm: CrmContactView; onClose: () => void }) {
  const router = useRouter();
  const [f, setF] = useState({
    job_title: crm.job_title ?? "",
    role: crm.role ?? "",
    mobile: crm.mobile ?? "",
    is_primary: crm.is_primary,
    is_billing: crm.is_billing,
    preferred_channel: crm.preferred_channel ?? "",
    marketing_consent: crm.marketing_consent,
    consent_source: crm.consent_source ?? "",
  });
  const [busy, setBusy] = useState(false);
  const check = (k: "is_primary" | "is_billing" | "marketing_consent", text: string, hint?: string) => (
    <label className="flex min-h-11 items-start gap-3 rounded-xl border p-3 text-sm">
      <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-primary" checked={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.checked })} />
      <span>
        <span className="block font-medium">{text}</span>
        {hint && <span className="block text-muted-foreground">{hint}</span>}
      </span>
    </label>
  );
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent title={`${contact.name || contact.email || "Contact"}: role & consent`} description="Their job, how they like to be reached, and whether they agreed to marketing. Service messages about their work are always allowed.">
        <form
          className="grid gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            const res = await saveContactCrm({ id: contact.id, ...f });
            setBusy(false);
            if (!res.ok) return void toast.error(res.error);
            toast.success("Saved");
            router.refresh();
            onClose();
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1 text-sm font-medium">
              Job title
              <Input value={f.job_title} onChange={(e) => setF({ ...f, job_title: e.target.value })} maxLength={120} placeholder="e.g. Facilities Manager" />
            </label>
            <label className="grid gap-1 text-sm font-medium">
              Role for Orion
              <NativeSelect value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>
                <option value="">Not set</option>
                {CONTACT_ROLES.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </NativeSelect>
            </label>
            <label className="grid gap-1 text-sm font-medium">
              Mobile
              <Input type="tel" value={f.mobile} onChange={(e) => setF({ ...f, mobile: e.target.value })} maxLength={40} />
            </label>
            <label className="grid gap-1 text-sm font-medium">
              Prefers
              <NativeSelect value={f.preferred_channel} onChange={(e) => setF({ ...f, preferred_channel: e.target.value })}>
                <option value="">No preference</option>
                {CHANNELS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </NativeSelect>
            </label>
          </div>
          {check("is_primary", "Primary contact", "The first person to call. One per client.")}
          {check("is_billing", "Billing contact", "Invoices and statements go to them.")}
          {check("marketing_consent", "Agreed to marketing", "News and offers (GDPR). Leave it off if you don't know.")}
          {f.marketing_consent && (
            <label className="grid gap-1 text-sm font-medium">
              How they agreed
              <NativeSelect value={f.consent_source} onChange={(e) => setF({ ...f, consent_source: e.target.value })}>
                <option value="">Choose…</option>
                {CONSENT_SOURCES.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </NativeSelect>
            </label>
          )}
          {crm.consent_at && f.marketing_consent && <p className="text-xs text-muted-foreground">Agreed {maltaWhen(crm.consent_at)}.</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy && <Loader2 className="animate-spin" aria-hidden />} Save
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ------------------------------------------------------------------ A site's own contacts
export function SiteContacts({ site, contacts, links, canEdit }: { site: AsSite; contacts: AsContact[]; links: SiteContactView[]; canEdit: boolean }) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [f, setF] = useState({ contact_id: "", role: "caretaker" });
  const [busy, setBusy] = useState(false);
  const mine = links.filter((l) => l.site_id === site.id);
  const free = contacts.filter((c) => !mine.some((l) => l.contact_id === c.id));
  if (!mine.length && (!canEdit || !contacts.length)) return null;
  return (
    <div className="grid gap-1 border-t pt-2" data-site-contacts={site.id}>
      <span className="text-xs font-medium text-muted-foreground">Site contacts</span>
      {mine.map((l) => {
        const c = contacts.find((k) => k.id === l.contact_id);
        return (
          <span key={l.contact_id} className="flex min-h-9 items-center gap-2 text-sm">
            <span className="min-w-0 flex-1 truncate">
              <span className="font-medium">{c?.name || c?.email || "Contact"}</span> <span className="text-muted-foreground">· {label(SITE_CONTACT_ROLES, l.role)}</span>
              {c?.phone && (
                <a href={`tel:${c.phone}`} className="ml-2 text-primary hover:underline">
                  {c.phone}
                </a>
              )}
            </span>
            {canEdit && (
              <Button
                size="icon"
                variant="ghost"
                aria-label={`Remove ${c?.name ?? "contact"} from ${site.name}`}
                onClick={async () => {
                  const res = await removeSiteContact({ site_id: site.id, contact_id: l.contact_id });
                  if (!res.ok) return void toast.error(res.error);
                  router.refresh();
                }}
              >
                <X aria-hidden />
              </Button>
            )}
          </span>
        );
      })}
      {canEdit && free.length > 0 && !adding && (
        <Button size="sm" variant="ghost" className="justify-self-start" onClick={() => setAdding(true)}>
          <Plus aria-hidden /> Site contact
        </Button>
      )}
      {adding && (
        <form
          className="grid gap-2 sm:grid-cols-[1fr_10rem_auto]"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!f.contact_id) return;
            setBusy(true);
            const res = await addSiteContact({ site_id: site.id, contact_id: f.contact_id, role: f.role });
            setBusy(false);
            if (!res.ok) return void toast.error(res.error);
            setAdding(false);
            setF({ contact_id: "", role: "caretaker" });
            router.refresh();
          }}
        >
          <NativeSelect aria-label="Contact" value={f.contact_id} onChange={(e) => setF({ ...f, contact_id: e.target.value })}>
            <option value="">Choose a contact…</option>
            {free.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name || c.email}
              </option>
            ))}
          </NativeSelect>
          <NativeSelect aria-label="Their role at this site" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>
            {SITE_CONTACT_ROLES.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </NativeSelect>
          <span className="flex gap-2">
            <Button type="submit" size="sm" className="h-11" disabled={busy || !f.contact_id}>
              {busy && <Loader2 className="animate-spin" aria-hidden />} Add
            </Button>
            <Button type="button" size="sm" variant="outline" className="h-11" onClick={() => setAdding(false)}>
              Cancel
            </Button>
          </span>
        </form>
      )}
    </div>
  );
}
