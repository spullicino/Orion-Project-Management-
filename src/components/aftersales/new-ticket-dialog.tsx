"use client";

import { originalOfFile, PendingFileMarkup } from "@/components/markup/markup";
import { withoutOriginal } from "@/lib/markup";
import { Camera, ImagePlus, MapPin, Plus, UserRound, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { createTicket } from "@/app/(app)/aftersales/actions";
import { Button } from "@/components/ui/button";
import { Field, MoreOptions, useDirty, useValidation } from "@/components/forms/field";
import { FormSheet, SheetCancel, SheetSubmit } from "@/components/forms/form-sheet";
import { SearchPicker, type PickItem } from "@/components/forms/search-picker";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { TICKET_PRIORITIES, TICKET_PRIORITY, ticketRef } from "@/lib/aftersales";
import { pushRecent } from "@/lib/recents";
import { newTicketSchema } from "@/lib/validation/aftersales";
import { fieldErrors } from "@/lib/validation/field-errors";
import type { AsLookups } from "@/types/aftersales";
import type { TicketPriority } from "@/types/database";
import { CustomerPicker } from "./customer-picker";
import { uploadTicketFile } from "./ticket-view";
import { AppliedTemplateNote, UseTemplateButton, useTemplateLink } from "@/components/templates/template-picker";
import { keepPerson, parseBody, summarize, type Summary, type TemplateRow, type TicketBody } from "@/lib/templates/model";

/** Staff open a ticket themselves (e.g. after a phone call). Emails to support@ will open them automatically (stage 2). */
/** Ask the page's New ticket form to open (from an empty list, for example). */
export const NEW_TICKET_EVENT = "orion:new-ticket";

export function NewTicketButton({ lookups, presetCustomer, openOnLoad = false, variant = "default" }: { lookups: AsLookups; presetCustomer?: { id: string; name: string }; /** Opened from a link (+ Create → Ticket: /aftersales?new=1). */ openOnLoad?: boolean; variant?: "default" | "outline" }) {
  const [open, setOpen] = useState(openOnLoad);
  // Drop ?new=1 from the address so going back or refreshing doesn't open it again.
  useEffect(() => {
    if (!openOnLoad) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("new");
    window.history.replaceState(null, "", `${url.pathname}${url.search}`);
  }, [openOnLoad]);
  // "New ticket" in an empty list opens this same form (Prompt 15).
  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener(NEW_TICKET_EVENT, show);
    return () => window.removeEventListener(NEW_TICKET_EVENT, show);
  }, []);
  return (
    <>
      <Button variant={variant} onClick={() => setOpen(true)}>
        <Plus aria-hidden /> New ticket
      </Button>
      {open && <NewTicketDialog lookups={lookups} presetCustomer={presetCustomer} onClose={() => setOpen(false)} />}
    </>
  );
}

function NewTicketDialog({ lookups, presetCustomer, onClose }: { lookups: AsLookups; presetCustomer?: { id: string; name: string }; onClose: () => void }) {
  const router = useRouter();
  const [subject, setSubject] = useState("");
  const [customer, setCustomer] = useState<{ id: string; name: string } | null>(presetCustomer ?? null);
  const [contactId, setContactId] = useState<string>(() => {
    const cs = presetCustomer ? lookups.contacts.filter((c) => c.customer_id === presetCustomer.id) : [];
    return cs.length === 1 ? cs[0].id : "";
  });
  const [siteId, setSiteId] = useState<string>(() => {
    const ss = presetCustomer ? lookups.sites.filter((s) => s.customer_id === presetCustomer.id) : [];
    return ss.length === 1 ? ss[0].id : "";
  });
  const [categoryId, setCategoryId] = useState("");
  const [priority, setPriority] = useState<TicketPriority>("normal");
  const [assignee, setAssignee] = useState<string | null>(null);
  const [report, setReport] = useState("");
  const [photos, setPhotos] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  /** Chosen here, so a retry after a lost answer opens one ticket, not two (Prompt 21). */
  const [ticketId] = useState(() => crypto.randomUUID());
  const [applied, setApplied] = useState<{ name: string; summary: Summary } | null>(null);
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);

  const contacts = customer ? lookups.contacts.filter((c) => c.customer_id === customer.id) : [];
  const sites = customer ? lookups.sites.filter((s) => s.customer_id === customer.id) : [];
  const siteItems: PickItem[] = sites.map((s) => ({ id: s.id, label: s.name, sub: s.address, icon: MapPin }));
  const peopleItems: PickItem[] = lookups.people.map((p) => ({ id: p.id, label: p.name, person: true }));
  const addPhotos = (files: FileList | null) => {
    // Read the files now: the picker is cleared straight after, which empties the list.
    const picked = Array.from(files ?? []);
    setPhotos((ps) => [...ps, ...picked].slice(0, 10));
  };

  const known = { people: new Map(lookups.people.map((p) => [p.id, p.name])), categories: new Map(lookups.categories.map((c) => [c.id, c.name])) };
  /**
   * A ticket template fills the subject, the usual report, priority (which sets the SLA), problem type and
   * owner. The client, site and contact are never in a template — they're always chosen here.
   * Someone or something this person can't pick is left blank (and the note says so, without naming them).
   */
  function applyTemplate(t: TemplateRow) {
    const p = parseBody("ticket", t.body);
    if (!p.ok) return void toast.error(p.error);
    const b = p.body as TicketBody;
    if (b.subject) setSubject(b.subject);
    setReport(b.report);
    setPriority(b.priority);
    setCategoryId(b.category_id && known.categories.has(b.category_id) ? b.category_id : "");
    setAssignee(keepPerson(b.assignee_id, known.people.keys()));
    setApplied({ name: t.name, summary: summarize("ticket", t.body, known) });
  }
  useTemplateLink("ticket", applyTemplate);

  const values = {
      id: ticketId,
      subject,
      priority,
      category_id: categoryId || null,
      customer_id: customer?.id ?? null,
      contact_id: contactId || null,
      site_id: siteId || null,
      assigned_to: assignee,
      report,
  };
  const parsed = newTicketSchema.safeParse(values);
  const v = useValidation(parsed.success ? {} : fieldErrors(parsed.error));
  const dirty = useDirty({ ...values, photos: photos.length });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    if (!v.check()) return;
    setBusy(true);
    const res = await createTicket(values);
    if (!res.ok) {
      setBusy(false);
      // Everything typed stays; the reason is shown above the buttons.
      return setFormError(res.error);
    }
    let allPhotos = true;
    for (const f of photos) allPhotos = (await uploadTicketFile(res.data!.id, f, null)) && allPhotos;
    setBusy(false);
    if (assignee) pushRecent("people", assignee);
    toast.success(`Ticket ${ticketRef(res.data!.number)} opened`);
    if (!allPhotos) toast.error("Some photos didn't upload — add them on the ticket.");
    onClose();
    router.push(`/aftersales/tickets/${res.data!.number}`);
  }

  return (
    <FormSheet
      title="New ticket"
      description="For a call or visit. Emails to support@ open tickets by themselves once Gmail is connected."
      onClose={onClose}
      onSubmit={submit}
      busy={busy}
      dirty={dirty}
      error={formError}
      footer={
        <>
          <SheetCancel />
          <SheetSubmit busy={busy} data-create-submit>
            {!busy && <Plus aria-hidden />} Open ticket
          </SheetSubmit>
        </>
      }
    >
      <div className="flex flex-wrap items-center gap-2">
        <UseTemplateButton kind="ticket" known={known} onApply={applyTemplate} />
        <span className="text-sm text-muted-foreground">Common problems, filled in for you.</span>
      </div>
      {applied && <AppliedTemplateNote name={applied.name} summary={applied.summary} onClear={() => setApplied(null)} />}
      <Field id="nt-subject" label="Subject" required error={v.error("subject")} onTouched={() => v.touch("subject")}>
        <Input value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={300} placeholder="e.g. Fire alarm panel beeping – Block B" autoFocus />
      </Field>
      <Field id="nt-customer" label="Client" hint="Search by name, contact, email or phone — or add a new one.">
        <CustomerPicker
          customers={lookups.customers}
          contacts={lookups.contacts}
          value={customer}
          onChange={(c) => {
            setCustomer(c ? { id: c.id, name: c.name } : null);
            setContactId(c?.contactId ?? "");
            const ss = c ? lookups.sites.filter((s) => s.customer_id === c.id) : [];
            setSiteId(ss.length === 1 ? ss[0].id : "");
          }}
        />
      </Field>
      {customer && (
        <Field id="nt-site" label="Site" hint={sites.length ? (sites.length === 1 ? "Their only site — filled in." : undefined) : "This client has no sites yet (add them on the client's page)."}>
          <SearchPicker items={siteItems} value={siteId || null} onChange={(id) => setSiteId(id ?? "")} placeholder={sites.length ? "Choose the site" : "No sites yet"} title="Which site?" searchPlaceholder="Find a site or address" icon={MapPin} disabled={!sites.length} />
        </Field>
      )}
      <Field id="nt-report" label="What did the client report?">
        <Textarea value={report} onChange={(e) => setReport(e.target.value)} rows={3} maxLength={20000} placeholder="e.g. Panel shows fault on zone 3 since yesterday evening" />
      </Field>
      <Field id="nt-assign" label="Assign to" hint="Optional — you can assign it later.">
        <SearchPicker items={peopleItems} value={assignee} onChange={setAssignee} placeholder="Not assigned yet" title="Assign to" searchPlaceholder="Find a colleague" recentKey="people" noneLabel="Not assigned yet" icon={UserRound} />
      </Field>
      <Field id="nt-photos" label="Photos" as="fieldset" hint="Optional — e.g. the fault, the panel's display.">
        <div className="grid gap-2">
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={() => camera.current?.click()} disabled={busy}>
              <Camera aria-hidden /> Take photo
            </Button>
            <Button type="button" variant="outline" onClick={() => gallery.current?.click()} disabled={busy}>
              <ImagePlus aria-hidden /> From gallery
            </Button>
            <input ref={camera} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => (addPhotos(e.target.files), (e.target.value = ""))} />
            <input ref={gallery} type="file" accept="image/*" multiple className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => (addPhotos(e.target.files), (e.target.value = ""))} />
          </div>
          {photos.length > 0 && (
            <ul className="flex flex-wrap gap-2">
              {photos.map((f, i) => (
                <li key={`${f.name}-${i}`} className="inline-flex min-h-9 max-w-full flex-wrap items-center gap-1 rounded-full border bg-muted/50 pl-3 text-sm" data-pending-file={f.name}>
                  <span className="truncate">{f.name}</span>
                  <PendingFileMarkup file={f} files={photos} onChange={setPhotos} max={10} />
                  <button type="button" aria-label={`Remove ${f.name}`} onClick={() => setPhotos(withoutOriginal(photos, f, originalOfFile))} className="hit-44 flex size-9 items-center justify-center">
                    <X className="size-4" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Field>
      <MoreOptions summary={[TICKET_PRIORITY[priority].label + " priority", lookups.categories.find((c) => c.id === categoryId)?.name, contacts.find((c) => c.id === contactId)?.name].filter(Boolean).join(" · ")}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="nt-priority" label="Priority">
            <NativeSelect value={priority} onChange={(e) => setPriority(e.target.value as TicketPriority)}>
              {TICKET_PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {TICKET_PRIORITY[p].label}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field id="nt-category" label="Category">
            <NativeSelect value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
              <option value="">—</option>
              {lookups.categories
                .filter((c) => c.active)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </NativeSelect>
          </Field>
        </div>
        {customer && contacts.length > 0 && (
          <Field id="nt-contact" label="Contact" hint={contacts.length === 1 ? "Their only contact — filled in." : undefined}>
            <NativeSelect value={contactId} onChange={(e) => setContactId(e.target.value)}>
              <option value="">—</option>
              {contacts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name || c.email || c.phone}
                </option>
              ))}
            </NativeSelect>
          </Field>
        )}
      </MoreOptions>
    </FormSheet>
  );
}
