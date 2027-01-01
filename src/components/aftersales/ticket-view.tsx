"use client";

import { MarkedBadge, MarkUpButton, originalOfFile, PendingFileMarkup } from "@/components/markup/markup";
import { canMarkUp, isMarkedName, withoutOriginal } from "@/lib/markup";
import { SearchPickerButton } from "@/components/forms/search-picker";
import { ArrowLeft, Building2, CalendarPlus, CircleDot, Clock, FileText, FolderKanban, Hand, Loader2, Lock, Mail, MapPin, MessageSquareReply, Paperclip, Pencil, Phone, Send, Trash2, UserRound, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { toast } from "sonner";
import {
  addTicketMessage,
  type ResolvedEmail,
  sendClosingEmail,
  createTicketFileUpload,
  deleteTicket,
  deleteTicketFile,
  deleteTicketMessage,
  registerTicketFile,
  sendTicketReplyEmail,
  updateTicket,
} from "@/app/(app)/aftersales/actions";
import { resendReply } from "@/app/(app)/aftersales/mail-actions";
import { DetailHeader, OverflowMenu, PersonChip, SelectButton, StickyActions, type OverflowItem } from "@/components/detail/detail-shell";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/status-badge";
import { Card, CardContent } from "@/components/ui/card";
import { useConfirm } from "@/components/ui/confirm";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { TICKET_MEANS } from "@/lib/aftersales-model";
import { hideCidPlaceholders, slaInfo, TICKET_PRIORITIES, TICKET_PRIORITY, TICKET_STATUS, TICKET_STATUSES, ticketRef } from "@/lib/aftersales";
import { uploadWithProgress } from "@/lib/offline/upload";
import { greetingName } from "@/lib/mail/rules";
import { cn, codeAndName } from "@/lib/utils";
import type { AsLookups, TicketDetail, TicketMessage } from "@/types/aftersales";
import type { TicketPatch } from "@/lib/validation/aftersales";
import type { TicketStatus } from "@/types/database";
import { SCHEDULE_VISIT_EVENT } from "./bookings-section";
import { CustomerPicker } from "./customer-picker";
import { SlaPill, WarrantyBadge } from "./pills";
import { LayoutTemplate } from "lucide-react";
import { useSaveAsTemplate } from "@/components/templates/save-as-template";

const when = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Malta" }).format(new Date(iso));
const size = (n: number | null) => (n == null ? "" : n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

/** Photos are made smaller (still readable) so they upload quickly; other files go as they are. */
async function prepare(file: File): Promise<{ blob: Blob; name: string; type: string }> {
  if (!file.type.startsWith("image/") || file.type === "image/heic" || file.type === "image/heif" || file.type === "image/gif") {
    return { blob: file, name: file.name, type: file.type || "application/octet-stream" };
  }
  try {
    const { default: imageCompression } = await import("browser-image-compression");
    const small = await imageCompression(file, { maxWidthOrHeight: 2200, initialQuality: 0.85, maxSizeMB: 1.8, useWebWorker: true, fileType: "image/jpeg" });
    return { blob: small, name: file.name.replace(/\.[^.]+$/, "") + ".jpg", type: "image/jpeg" };
  } catch {
    return { blob: file, name: file.name, type: file.type };
  }
}

export async function uploadTicketFile(
  ticketId: string,
  file: File,
  messageId: string | null,
  visit?: { visit_id: string; file_role: "photo_before" | "photo_after" | "photo" },
): Promise<boolean> {
  const { blob, name, type } = await prepare(file);
  const meta = { ticket_id: ticketId, id: crypto.randomUUID(), message_id: messageId, file_name: name.slice(0, 200) || "file", mime_type: type, size: blob.size, ...(visit ?? {}) };
  const start = await createTicketFileUpload(meta);
  if (!start.ok) return void toast.error(start.error), false;
  try {
    await uploadWithProgress(start.data!.signedUrl, blob, () => {}, type);
  } catch {
    toast.error(`“${name}” didn't finish uploading — check your signal and try again.`);
    return false;
  }
  const saved = await registerTicketFile(meta);
  if (!saved.ok) return void toast.error(saved.error), false;
  return true;
}

/** The closing email as the customer will read it (same fields as fillTemplate on the server). */
const fillClosing = (text: string, ticket: string, name: string | null, subject: string) =>
  text.replaceAll("{ticket}", ticket).replaceAll("{name}", name ?? "customer").replaceAll("{subject}", subject).replaceAll("{portal}", "");

type Mode = "reply" | "note" | "customer";
const MODES: { value: Mode; label: string; icon: typeof Send; hint: string }[] = [
  { value: "reply", label: "Reply to customer", icon: MessageSquareReply, hint: "Saved on the ticket. Gmail isn't connected yet (Aftersales → Settings) — until then, send it from Gmail too." },
  { value: "note", label: "Internal note", icon: Lock, hint: "Only people with Aftersales see notes — never the customer." },
  { value: "customer", label: "Customer said…", icon: Phone, hint: "Write down what the customer told you, e.g. on the phone or on site." },
];

function Message({ m, canDelete, onDelete, onRetry }: { m: TicketMessage; canDelete: boolean; onDelete: () => void; onRetry?: () => Promise<void> }) {
  const [retrying, setRetrying] = useState(false);
  if (m.kind === "event") {
    return (
      <li className="flex justify-center px-2">
        <span className={cn("text-center text-xs text-muted-foreground", m.email_status === "failed" && "text-destructive")}>
          {m.body} · {m.author ?? "System"} · {when(m.created_at)}
        </span>
      </li>
    );
  }
  const style =
    m.kind === "customer"
      ? {
          box: "bg-muted/60 border",
          who: m.from_name || m.from_email || "Customer",
          tag:
            m.via === "portal"
              ? "via the portal"
              : m.from_email && m.from_name
                ? m.from_email
                : m.author && !m.from_email
                  ? `written down by ${m.author}`
                  : null,
        }
      : m.kind === "reply"
        ? {
            box: cn("border md:ml-10", m.email_status === "failed" ? "border-destructive/50 bg-destructive/5" : "border-primary/30 bg-primary/10"),
            who: m.author ?? "Orion",
            tag: m.email_status === "sent" ? `Emailed${m.email_to ? ` to ${m.email_to}` : ""}` : m.email_status === "failed" ? "Email not sent" : "Not emailed",
          }
        : { box: "bg-amber-500/10 border border-amber-500/40 md:ml-10", who: m.author ?? "Someone", tag: "Internal note" };
  return (
    <li className={cn("grid gap-1 rounded-xl p-3", style.box)}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
        {m.kind === "customer" ? <Mail className="size-3.5 text-muted-foreground" aria-hidden /> : m.kind === "note" ? <Lock className="size-3.5 text-amber-700 dark:text-amber-400" aria-hidden /> : <MessageSquareReply className="size-3.5 text-primary" aria-hidden />}
        <span className="font-semibold">{style.who}</span>
        {style.tag && <span className="text-muted-foreground">· {style.tag}</span>}
        <span className="ml-auto text-muted-foreground">{when(m.created_at)}</span>
        {canDelete && (
          <button type="button" onClick={onDelete} aria-label="Delete this message" className="-my-2 -mr-2 flex size-9 items-center justify-center rounded-lg text-muted-foreground hover:text-destructive">
            <Trash2 className="size-4" aria-hidden />
          </button>
        )}
      </div>
      <p className="whitespace-pre-wrap break-words text-sm">{hideCidPlaceholders(m.body)}</p>
      {m.email_status === "failed" && onRetry && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-destructive">
          <span className="min-w-0 flex-1">{m.email_error ?? "The email couldn't be sent."}</span>
          <Button
            size="sm"
            variant="outline"
            disabled={retrying}
            onClick={async () => {
              setRetrying(true);
              await onRetry();
              setRetrying(false);
            }}
          >
            {retrying ? <Loader2 className="animate-spin" aria-hidden /> : <Send aria-hidden />} Try again
          </Button>
        </div>
      )}
    </li>
  );
}

/** A long conversation opens on its latest messages. */
const RECENT_MESSAGES = 6;

export function TicketView({
  ticket,
  lookups,
  meId,
  isManager,
  today,
  mailbox,
  closingEmail = null,
  nowMs,
  visits,
  siteProject = null,
  visitCount = null,
  asset = null,
  canSchedule = false,
}: {
  /** The equipment / maintenance plan this ticket is the job for (none: "Not recorded"). */
  asset?: { id: string; title: string } | null;
  /** Technicians and up: Schedule visit is the first action. */
  canSchedule?: boolean;
  /** Visits + bookings, for the "On this page" links. */
  visitCount?: number | null;
  /** The site's original project (database update 0070). */
  siteProject?: { id: string; name: string; code: string | null } | null;
  /** The automatic "your ticket is closed" email (database update 0059): on/off and its text. */
  closingEmail?: { on: boolean; text: string } | null;
  /** Job visits section (database update 0048). */
  visits?: React.ReactNode;
  ticket: TicketDetail;
  lookups: AsLookups;
  meId: string;
  isManager: boolean;
  today: string;
  /** The connected support@ mailbox, or null when Gmail isn't connected. */
  mailbox: string | null;
  nowMs: number;
}) {
  const router = useRouter();
  const { confirm, dialog } = useConfirm();
  const [saving, setSaving] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>("reply");
  const [body, setBody] = useState("");
  const [fromName, setFromName] = useState("");
  const [thenStatus, setThenStatus] = useState<"" | TicketStatus>("");
  const [files, setFiles] = useState<File[]>([]);
  const [sending, setSending] = useState(false);
  const [editSubject, setEditSubject] = useState(false);
  const [emailIt, setEmailIt] = useState(true);
  const pick = useRef<HTMLInputElement>(null);

  const customer = lookups.customers.find((c) => c.id === ticket.customer_id) ?? null;
  const contacts = customer ? lookups.contacts.filter((c) => c.customer_id === customer.id) : [];
  const sites = customer ? lookups.sites.filter((s) => s.customer_id === customer.id) : [];
  const site = lookups.sites.find((s) => s.id === ticket.site_id) ?? null;
  const contact = lookups.contacts.find((c) => c.id === ticket.contact_id) ?? null;
  // Who a reply goes to: the contact, else whoever last wrote.
  const replyTo = contact?.email ?? [...ticket.messages].reverse().find((m) => m.kind === "customer" && m.from_email)?.from_email ?? null;
  const willEmail = mode === "reply" && !!mailbox && !!replyTo && emailIt;
  const replyName = contact?.name || [...ticket.messages].reverse().find((m) => m.kind === "customer" && m.from_email === replyTo)?.from_name || null;
  // Marking it resolved emails the customer "your ticket is closed" (they can choose not to).
  const canTellClosed = !!mailbox && !!replyTo && !!closingEmail?.on && ticket.status !== "resolved" && ticket.status !== "closed";
  const [tellClosed, setTellClosed] = useState(true);
  const [resolving, setResolving] = useState(false);
  const closingPreview = closingEmail ? fillClosing(closingEmail.text, ticketRef(ticket.number), greetingName(replyName, replyTo), ticket.subject) : "";
  // The closing email can be changed before it's sent (e.g. "Dear Mr Borg").
  const [closingText, setClosingText] = useState("");

  function reportClosing(r: ResolvedEmail | undefined) {
    if (r?.emailed) toast.success(`Closing email sent to ${r.emailed}`);
    else if (r?.emailError) toast.error(`Resolved, but the closing email wasn't sent: ${r.emailError}`);
    else if (r?.emailSkipped) toast.warning(`Resolved. No closing email was sent: ${r.emailSkipped}`, { duration: 10_000 });
  }

  async function save(field: string, patch: TicketPatch, ok?: string, tellCustomer?: boolean, closing?: string) {
    setSaving(field);
    const res = await updateTicket(ticket.id, patch, { tellCustomer, closingText: tellCustomer && closing?.trim() ? closing : undefined });
    setSaving(null);
    if (!res.ok) return void toast.error(res.error);
    if (ok) toast.success(ok);
    reportClosing(res.data);
    router.refresh();
  }

  async function send() {
    setSending(true);
    const closing = thenStatus === "resolved" && canTellClosed;
    const res = await addTicketMessage({
      ticket_id: ticket.id,
      kind: mode,
      body,
      from_name: fromName,
      status: thenStatus || undefined,
      tell_customer: closing ? tellClosed : false,
      closing_text: closing && tellClosed && closingText.trim() ? closingText : undefined,
      email_after: willEmail,
    });
    if (!res.ok) {
      setSending(false);
      return void toast.error(res.error);
    }
    let allFiles = true;
    for (const f of files) allFiles = (await uploadTicketFile(ticket.id, f, res.data!.id)) && allFiles;
    let emailed: string | null = null;
    if (willEmail) {
      const sent = await sendTicketReplyEmail(res.data!.id);
      if (sent.ok) emailed = sent.data!.to;
      else toast.error(`Saved, but the email wasn't sent: ${sent.error}`);
      // The closing email follows the reply, in the same conversation.
      if (sent.ok && closing && tellClosed) {
        const c = await sendClosingEmail(ticket.id, closingText.trim() ? closingText : undefined);
        if (c.ok) reportClosing(c.data);
      }
    } else reportClosing(res.data);
    setSending(false);
    setBody("");
    setFromName("");
    setThenStatus("");
    setTellClosed(true);
    setFiles([]);
    toast.success(mode === "note" ? "Note added" : emailed ? `Reply emailed to ${emailed}` : mode === "reply" ? "Reply saved" : "Saved");
    if (!allFiles) toast.error("Some files didn't upload — add them again.");
    router.refresh();
  }

  const conversation = ticket.messages;
  const composer = useRef<HTMLTextAreaElement>(null);
  const assigneeName = lookups.people.find((p) => p.id === ticket.assigned_to)?.name ?? null;
  const canTake = !ticket.assigned_to && lookups.people.some((p) => p.id === meId);
  // Schedule visit: the first thing to do on an open ticket (opens the booking form in the Visits section).
  const showSchedule = canSchedule && !!visits && ticket.status !== "closed" && ticket.status !== "resolved";
  const scheduleVisit = () => {
    document.getElementById("ticket-visits")?.scrollIntoView({ behavior: "smooth", block: "start" });
    window.dispatchEvent(new Event(SCHEDULE_VISIT_EVENT));
  };
  // A long conversation shows its latest messages first; the earlier ones are a tap away.
  const [allMessages, setAllMessages] = useState(false);
  const hiddenCount = allMessages ? 0 : Math.max(0, conversation.length - RECENT_MESSAGES);
  const outcome = ticket.closed_at ? `Closed ${when(ticket.closed_at)}` : ticket.resolved_at ? `Resolved ${when(ticket.resolved_at)}` : "Open — not resolved yet";

  /** Reply: straight to the box (the sticky bar hides while you type). */
  function startReply() {
    setMode("reply");
    const box = composer.current;
    if (!box) return;
    box.closest("[id]")?.scrollIntoView({ behavior: "smooth", block: "start" });
    box.focus({ preventScroll: true });
  }
  const takeIt = () => save("assigned", { assigned_to: meId }, "It's yours");
  function changeStatus(status: TicketStatus) {
    if (status === ticket.status) return;
    if (status === "resolved" && canTellClosed) {
      setTellClosed(true);
      setClosingText(closingPreview);
      setResolving(true);
    } else void save("status", { status }, `Status: ${TICKET_STATUS[status].label}`);
  }
  const statusSelect = (label: string, className?: string) => (
    <SelectButton label={label} icon={CircleDot} value={ticket.status} disabled={saving === "status"} onChange={(v) => changeStatus(v as TicketStatus)} className={className} data-ticket-status>
      {TICKET_STATUSES.map((s) => (
        <option key={s} value={s}>
          {TICKET_STATUS[s].label}
        </option>
      ))}
    </SelectButton>
  );
  const assignSelect = (label: string, className?: string) => (
    // Searchable, recent first (Prompt 10) — no long dropdown of everyone.
    <SearchPickerButton
      label={label}
      icon={UserRound}
      items={lookups.people.map((p) => ({ id: p.id, label: p.id === meId ? `${p.name} (me)` : p.name, person: true }))}
      value={ticket.assigned_to}
      onChange={(v) => save("assigned", { assigned_to: v || null }, v ? `Assigned to ${v === meId ? "you" : (lookups.people.find((p) => p.id === v)?.name ?? "them")}` : "Unassigned")}
      title={`Who should handle ${ticketRef(ticket.number)}?`}
      searchPlaceholder="Find a colleague"
      recentKey="people"
      noneLabel="Not assigned"
      disabled={saving === "assigned"}
      className={className}
      data-ticket-assign
    />
  );
  const asTemplate = useSaveAsTemplate();
  const overflow: OverflowItem[] = [
    { key: "subject", label: "Change the subject", icon: Pencil, onSelect: () => setEditSubject(true) },
    // The client, site, contact and the conversation are never copied (Prompt 21).
    { key: "template", label: "Save as template", icon: LayoutTemplate, onSelect: () => void asTemplate.open("ticket", ticket.id) },
    { key: "customer", label: "Open the client", icon: Building2, href: customer ? `/clients/${customer.id}` : undefined, hidden: !customer },
    { key: "project", label: "Open the original project", icon: FolderKanban, href: siteProject ? `/projects/${siteProject.id}/board` : undefined, hidden: !siteProject },
    {
      key: "delete",
      label: "Delete ticket…",
      icon: Trash2,
      destructive: true,
      hidden: !isManager,
      onSelect: async () => {
        if (
          !(await confirm(`Delete ${ticketRef(ticket.number)}?`, {
            body: "The ticket, its conversation and its files are deleted for good. To keep it, set it to Closed instead.",
            typeToConfirm: ticketRef(ticket.number),
          }))
        )
          return;
        const res = await deleteTicket(ticket.id);
        if (!res.ok) return void toast.error(res.error);
        toast.success("Ticket deleted");
        router.push("/aftersales");
      },
    },
  ];
  const fieldLabel = "grid min-w-0 gap-1 text-xs font-medium text-muted-foreground";

  return (
    <div className="grid gap-4">
      {dialog}
      {asTemplate.element}
      <Link href="/aftersales" className="inline-flex h-11 items-center gap-1 justify-self-start text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> Tickets
      </Link>

      <DetailHeader
        reference={ticketRef(ticket.number)}
        title={ticket.subject}
        status={
          <>
            <StatusBadge status={TICKET_STATUS[ticket.status]} srPrefix="Status" />
            <SlaPill info={slaInfo(ticket, nowMs)} showPaused />
            {site && <WarrantyBadge end={site.warranty_end} today={today} />}
          </>
        }
        meta={[
          { key: "where", icon: Building2, label: "Client and site", value: [customer?.name, site?.name].filter(Boolean).join(" · ") || <span className="text-muted-foreground">No client yet</span> },
          { key: "address", icon: MapPin, label: "Address", value: site?.address },
          { key: "owner", icon: UserRound, label: "Assigned to", value: assigneeName ? <PersonChip name={assigneeName} /> : <span className="text-muted-foreground">Not assigned</span> },
          {
            key: "due",
            icon: Clock,
            label: "To be fixed by",
            value: ticket.resolve_due && !ticket.resolved_at ? (ticket.paused_since ? "Clock stopped while waiting" : `Fix by ${when(ticket.resolve_due)}`) : null,
          },
          {
            key: "opened",
            icon: ticket.source === "email" ? Mail : CalendarPlus,
            label: "Opened",
            value: `Opened ${when(ticket.created_at)}${ticket.creator ? ` by ${ticket.creator}` : ""}${ticket.source === "email" ? " · from an email" : ticket.source === "portal" ? " · from the customer portal" : ""}`,
          },
        ]}
        sections={[
          { id: "ticket-visits", label: "Visits", count: visitCount },
          { id: "ticket-conversation", label: "Conversation", count: conversation.filter((m) => m.kind !== "event").length },
          { id: "ticket-files", label: "Files", count: ticket.files.length },
          { id: "ticket-reply", label: "Reply" },
        ]}
        actions={
          <>
            {showSchedule && (
              <Button onClick={scheduleVisit} data-primary-action data-header-schedule>
                <CalendarPlus aria-hidden /> Schedule visit
              </Button>
            )}
            <Button variant={showSchedule ? "outline" : "default"} onClick={startReply} data-primary-action={showSchedule ? undefined : true}>
              <MessageSquareReply aria-hidden /> Reply
            </Button>
            {canTake && (
              <Button variant="outline" disabled={!!saving} onClick={takeIt}>
                <Hand aria-hidden /> Take it
              </Button>
            )}
            {/* The current status and assignee are shown once, in the header; these change them. */}
            {statusSelect("Change status")}
            {assignSelect(assigneeName ? "Reassign" : "Assign")}
            <OverflowMenu items={overflow} />
          </>
        }
      />

      {/* Phones: Visits first, then the ticket's details, then the conversation. Computers: details on the right. */}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px] lg:grid-rows-[auto_1fr] lg:items-start">
        {visits && (
          <section id="ticket-visits" className="grid scroll-mt-24 gap-4 lg:col-start-1 lg:row-start-1" aria-label="Visits">
            {visits}
          </section>
        )}
        {/* The ticket: the problem, who it's for, how urgent, who owns it and how it ended. */}
        <Card className="lg:col-start-2 lg:row-span-2 lg:row-start-1" data-ticket-card>
          <CardContent className="grid gap-3 p-4">
            <div>
              <h2 className="text-sm font-semibold">Ticket</h2>
              <p className="text-xs text-muted-foreground">{TICKET_MEANS}</p>
            </div>
            <label className={fieldLabel}>
              Priority
              <NativeSelect value={ticket.priority} disabled={saving === "priority"} onChange={(e) => save("priority", { priority: e.target.value as TicketDetail["priority"] })}>
                {TICKET_PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {TICKET_PRIORITY[p].label}
                  </option>
                ))}
              </NativeSelect>
            </label>
            <label className={fieldLabel}>
              Problem type
              <NativeSelect value={ticket.category_id ?? ""} disabled={saving === "category"} onChange={(e) => save("category", { category_id: e.target.value || null })}>
                <option value="">—</option>
                {lookups.categories
                  .filter((c) => c.active || c.id === ticket.category_id)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </NativeSelect>
            </label>
            <div className={fieldLabel}>
              <span>Client</span>
              <CustomerPicker
                customers={lookups.customers}
                contacts={lookups.contacts}
                value={customer ? { id: customer.id, name: customer.name } : null}
                disabled={saving === "customer"}
                onChange={(c) => {
                  const ss = c ? lookups.sites.filter((s) => s.customer_id === c.id) : [];
                  save("customer", { customer_id: c?.id ?? null, contact_id: c?.contactId ?? null, site_id: ss.length === 1 ? ss[0].id : null });
                }}
              />
              {customer && (
                <Link href={`/clients/${customer.id}`} className="justify-self-start text-sm font-medium text-primary hover:underline">
                  Open client — sites, contacts, other tickets
                </Link>
              )}
            </div>
            {customer && (
              <div className="grid grid-cols-2 gap-3">
                <label className={fieldLabel}>
                  Contact
                  <NativeSelect value={ticket.contact_id ?? ""} disabled={saving === "contact"} onChange={(e) => save("contact", { contact_id: e.target.value || null })}>
                    <option value="">—</option>
                    {contacts.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name || c.email || c.phone}
                      </option>
                    ))}
                  </NativeSelect>
                </label>
                <label className={fieldLabel}>
                  Site
                  <NativeSelect value={ticket.site_id ?? ""} disabled={saving === "site"} onChange={(e) => save("site", { site_id: e.target.value || null })}>
                    <option value="">{sites.length ? "—" : "No sites yet"}</option>
                    {sites.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </NativeSelect>
                </label>
              </div>
            )}
            {contact && (contact.email || contact.phone) && (
              <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                {contact.email && (
                  <a href={`mailto:${contact.email}?subject=${encodeURIComponent(`[${ticketRef(ticket.number)}] ${ticket.subject}`)}`} className="inline-flex min-h-9 items-center gap-1 text-primary hover:underline">
                    <Mail className="size-4" aria-hidden /> {contact.email}
                  </a>
                )}
                {contact.phone && (
                  <a href={`tel:${contact.phone}`} className="inline-flex min-h-9 items-center gap-1 text-primary hover:underline">
                    <Phone className="size-4" aria-hidden /> {contact.phone}
                  </a>
                )}
              </p>
            )}
            {siteProject && (
              <Link href={`/projects/${siteProject.id}/board`} className="inline-flex min-h-9 items-center gap-1 text-sm text-primary hover:underline">
                <FolderKanban className="size-4 shrink-0" aria-hidden /> Original project: {codeAndName(siteProject.name, siteProject.code)}
              </Link>
            )}
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 border-t pt-3 text-sm" data-ticket-model>
              <dt className="text-muted-foreground">Asset</dt>
              <dd className="min-w-0 break-words">
                {asset ? (
                  <Link href={`/aftersales/maintenance/${asset.id}`} className="font-medium text-primary hover:underline">
                    {asset.title}
                  </Link>
                ) : (
                  <span className="text-muted-foreground">Not recorded</span>
                )}
              </dd>
              <dt className="text-muted-foreground">Owner</dt>
              <dd>{assigneeName ?? <span className="text-muted-foreground">Not assigned</span>}</dd>
              <dt className="text-muted-foreground">Outcome</dt>
              <dd data-ticket-outcome>{outcome}</dd>
            </dl>
            <dl className="grid grid-cols-2 gap-x-3 gap-y-1 border-t pt-3 text-xs">
              <dt className="col-span-2 text-sm font-semibold text-foreground">SLA</dt>
              {ticket.first_response_due && (
                <>
                  <dt className="text-muted-foreground">First reply due</dt>
                  <dd className={cn(!ticket.first_response_at && !ticket.paused_since && new Date(ticket.first_response_due).getTime() < nowMs && "font-semibold text-destructive")}>
                    {when(ticket.first_response_due)}
                  </dd>
                </>
              )}
              <dt className="text-muted-foreground">First reply</dt>
              <dd className={cn(ticket.first_response_at && ticket.first_response_due && ticket.first_response_at > ticket.first_response_due && "text-destructive")}>
                {ticket.first_response_at ? `${when(ticket.first_response_at)}${ticket.first_response_due ? (ticket.first_response_at <= ticket.first_response_due ? " · on time" : " · late") : ""}` : "Not yet"}
              </dd>
              <dt className="text-muted-foreground">Client last wrote</dt>
              <dd>{ticket.last_customer_at ? when(ticket.last_customer_at) : "—"}</dd>
              {ticket.resolved_at && (
                <>
                  <dt className="text-muted-foreground">Resolved</dt>
                  <dd>{when(ticket.resolved_at)}</dd>
                </>
              )}
            </dl>
          </CardContent>
        </Card>

        {/* Conversation */}
        <div className="grid gap-4 lg:col-start-1 lg:row-start-2">
          <ol id="ticket-conversation" className="grid scroll-mt-24 gap-3" aria-label="Conversation">
            {hiddenCount > 0 && (
              <li>
                <Button variant="outline" className="h-11 w-full" onClick={() => setAllMessages(true)} data-show-earlier>
                  Show {hiddenCount} earlier {hiddenCount === 1 ? "message" : "messages"}
                </Button>
              </li>
            )}
            {conversation.slice(hiddenCount).map((m) => (
              <Message
                key={m.id}
                m={m}
                canDelete={isManager && m.kind !== "event"}
                onRetry={
                  m.kind === "reply" && mailbox
                    ? async () => {
                        const res = await resendReply(m.id);
                        if (!res.ok) return void toast.error(res.error);
                        toast.success(`Emailed to ${res.data!.to}`);
                        router.refresh();
                      }
                    : undefined
                }
                onDelete={async () => {
                  if (!(await confirm("Delete this message?", { body: "It's removed from the ticket for good." }))) return;
                  const res = await deleteTicketMessage(m.id);
                  if (!res.ok) return void toast.error(res.error);
                  router.refresh();
                }}
              />
            ))}
          </ol>

          {ticket.files.length > 0 && (
            <section id="ticket-files" className="grid scroll-mt-24 gap-2 rounded-xl border p-3" aria-label="Files">
              <h2 className="text-sm font-semibold">Files ({ticket.files.length})</h2>
              <ul className="grid gap-1">
                {ticket.files.map((f) => (
                  <li key={f.id} className="flex min-w-0 items-center gap-2">
                    <a href={`/api/aftersales-files/${f.id}`} target="_blank" rel="noopener" className="flex min-h-11 min-w-0 flex-1 flex-wrap items-center gap-x-2 rounded-lg px-1 py-1 hover:bg-accent">
                      <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                      <span className="min-w-0 flex-1 truncate text-sm font-medium text-primary">{f.file_name}</span>
                      {/* On phones this line goes under the name, so the name keeps the width. */}
                      <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground max-sm:basis-full max-sm:pl-6">
                        {isMarkedName(f.file_name) && <MarkedBadge />}
                        {size(f.size_bytes)} · {f.uploader ?? ""}
                      </span>
                    </a>
                    {/* A new marked copy on the same ticket (and the same message or visit); the original stays. */}
                    {canMarkUp(f.mime_type, f.file_name) && (
                      <MarkUpButton
                        source={{ url: `/api/aftersales-files/${f.id}`, name: f.file_name }}
                        className="shrink-0"
                        onMarked={async (m) => {
                          const visit = f.visit_id ? { visit_id: f.visit_id, file_role: f.file_role === "photo_before" || f.file_role === "photo_after" ? f.file_role : ("photo" as const) } : undefined;
                          if (await uploadTicketFile(ticket.id, m, f.message_id ?? null, visit)) {
                            toast.success("Marked copy added — the original is kept.");
                            router.refresh();
                          }
                        }}
                      />
                    )}
                    {(isManager || f.uploaded_by === meId) && (
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Remove ${f.file_name}`}
                        onClick={async () => {
                          if (!(await confirm(`Remove “${f.file_name}”?`))) return;
                          const res = await deleteTicketFile(f.id);
                          if (!res.ok) return void toast.error(res.error);
                          router.refresh();
                        }}
                      >
                        <Trash2 aria-hidden />
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* Write */}
          <Card id="ticket-reply" className="scroll-mt-24">
            <CardContent className="grid gap-3 p-4">
              <div className="-mx-1 flex gap-1 overflow-x-auto px-1" role="tablist" aria-label="What are you writing?">
                {MODES.map((m) => (
                  <button
                    key={m.value}
                    type="button"
                    role="tab"
                    aria-selected={mode === m.value}
                    onClick={() => setMode(m.value)}
                    className={cn(
                      "inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full border px-3 text-sm font-medium",
                      mode === m.value ? (m.value === "note" ? "border-amber-500 bg-amber-500/15" : "border-primary bg-primary text-primary-foreground") : "bg-card hover:bg-accent",
                    )}
                  >
                    <m.icon className="size-4" aria-hidden /> {m.label}
                  </button>
                ))}
              </div>
              {mode === "reply" && mailbox ? (
                replyTo ? (
                  <label className="flex min-h-11 items-center gap-3 text-sm">
                    <input type="checkbox" className="size-5 shrink-0 accent-[var(--primary)]" checked={emailIt} onChange={(e) => setEmailIt(e.target.checked)} />
                    <span className="min-w-0">
                      Email it to <strong className="break-all">{replyTo}</strong> from {mailbox}
                      <span className="block text-xs text-muted-foreground">In the same email conversation, with any files you attach. Untick to only save it here.</span>
                    </span>
                  </label>
                ) : (
                  <p className="text-xs text-muted-foreground">This ticket has no customer email address, so the reply is only saved here. Add a contact with an email to send replies.</p>
                )
              ) : (
                <p className="text-xs text-muted-foreground">{MODES.find((m) => m.value === mode)!.hint}</p>
              )}
              {mode === "customer" && (
                <Input value={fromName} onChange={(e) => setFromName(e.target.value)} maxLength={160} placeholder={`Who said it? e.g. ${contact?.name || "Mr Borg"}`} aria-label="Who said it" />
              )}
              <Textarea
                ref={composer}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                rows={4}
                maxLength={20000}
                aria-label="Message"
                placeholder={mode === "reply" ? "Write your reply to the customer…" : mode === "note" ? "Write a note for the team…" : "What did the customer say?"}
              />
              {files.length > 0 && (
                <ul className="flex flex-wrap gap-2">
                  {files.map((f, i) => (
                    <li key={`${f.name}-${i}`} className="inline-flex min-h-9 max-w-full flex-wrap items-center gap-1 rounded-full border bg-muted/50 pl-3 text-sm" data-pending-file={f.name}>
                      <span className="truncate">{f.name}</span>
                      <PendingFileMarkup file={f} files={files} onChange={setFiles} max={10} />
                      <button type="button" aria-label={`Remove ${f.name}`} onClick={() => setFiles(withoutOriginal(files, f, originalOfFile))} className="hit-44 flex size-9 items-center justify-center">
                        <X className="size-4" aria-hidden />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={pick}
                  type="file"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    setFiles([...files, ...Array.from(e.target.files ?? [])].slice(0, 10));
                    e.target.value = "";
                  }}
                />
                <Button type="button" variant="outline" onClick={() => pick.current?.click()} disabled={sending}>
                  <Paperclip aria-hidden /> Attach
                </Button>
                <NativeSelect className="w-auto min-w-0 flex-1 sm:flex-none" aria-label="Then set the status" value={thenStatus} onChange={(e) => {
                    const next = e.target.value as TicketStatus | "";
                    if (next === "resolved" && thenStatus !== "resolved") setClosingText(closingPreview);
                    setThenStatus(next);
                  }}>
                  <option value="">Keep status</option>
                  <option value="waiting">Then: Waiting for customer</option>
                  <option value="in_progress">Then: In progress</option>
                  <option value="resolved">Then: Resolved</option>
                </NativeSelect>
                {thenStatus === "resolved" && canTellClosed && (
                  <label className="flex min-h-11 w-full items-center gap-3 text-sm">
                    <input type="checkbox" className="size-5 shrink-0 accent-[var(--primary)]" checked={tellClosed} onChange={(e) => setTellClosed(e.target.checked)} />
                    <span className="min-w-0">
                      Also email <strong className="break-all">{replyTo}</strong> that the ticket is closed
                      <span className="block text-xs text-muted-foreground">Sent after your reply. Untick for tickets that don&apos;t need it.</span>
                    </span>
                  </label>
                )}
                {thenStatus === "resolved" && canTellClosed && tellClosed && (
                  <div className="grid w-full gap-1.5">
                    <Textarea aria-label="Closing email" value={closingText} onChange={(e) => setClosingText(e.target.value)} rows={9} maxLength={8000} className="text-base md:text-sm" />
                    <p className="text-xs text-muted-foreground">The closing email — change it if you like (e.g. how you greet the customer). Your signature is added below.</p>
                  </div>
                )}
                <Button className="ml-auto" onClick={send} disabled={sending || !body.trim() || (thenStatus === "resolved" && canTellClosed && tellClosed && !closingText.trim())}>
                  {sending ? <Loader2 className="animate-spin" aria-hidden /> : <Send aria-hidden />}
                  {mode === "note" ? "Add note" : willEmail ? "Send" : "Save"}
                </Button>
              </div>
            </CardContent>
          </Card>

        </div>
      </div>

      {/* Phones: the next actions stay at the bottom — no scrolling past the history to find them. */}
      <StickyActions label="Ticket actions">
        <Button onClick={startReply} data-primary-action>
          <MessageSquareReply aria-hidden /> Reply
        </Button>
        {statusSelect("Status")}
        {canTake ? (
          <Button variant="outline" disabled={!!saving} onClick={takeIt}>
            <Hand aria-hidden /> Take it
          </Button>
        ) : (
          assignSelect("Assign")
        )}
      </StickyActions>

      {resolving && (
        <Dialog open onOpenChange={(o) => !o && saving !== "status" && setResolving(false)}>
          <DialogContent title="Mark as resolved" description={`${ticketRef(ticket.number)} · ${ticket.subject}`}>
            <form
              className="grid gap-3"
              onSubmit={async (e) => {
                e.preventDefault();
                if (tellClosed && !closingText.trim()) return void toast.error("Write the email, or untick it");
                await save("status", { status: "resolved" }, tellClosed ? undefined : "Resolved", tellClosed, closingText);
                setResolving(false);
              }}
            >
              <label className="flex min-h-11 items-center gap-3 text-sm">
                <input type="checkbox" className="size-5 shrink-0 accent-[var(--primary)]" checked={tellClosed} onChange={(e) => setTellClosed(e.target.checked)} />
                <span className="min-w-0">
                  Email <strong className="break-all">{replyTo}</strong> that the ticket is closed
                  <span className="block text-xs text-muted-foreground">From {mailbox}, in the same email conversation. If they reply, the ticket opens again.</span>
                </span>
              </label>
              {tellClosed && (
                <div className="grid gap-1.5">
                  <Textarea
                    aria-label="Closing email"
                    value={closingText}
                    onChange={(e) => setClosingText(e.target.value)}
                    rows={9}
                    maxLength={8000}
                    className="text-base md:text-sm"
                  />
                  <p className="text-xs text-muted-foreground">You can change it before sending — e.g. how you greet the customer. Your signature is added below.</p>
                </div>
              )}
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" disabled={saving === "status"} onClick={() => setResolving(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={saving === "status"}>
                  {saving === "status" ? <Loader2 className="animate-spin" aria-hidden /> : tellClosed ? <Send aria-hidden /> : null}
                  {tellClosed ? "Resolve and email" : "Resolve"}
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      )}

      {editSubject && <SubjectDialog subject={ticket.subject} onClose={() => setEditSubject(false)} onSave={(s) => save("subject", { subject: s }, "Saved")} />}
    </div>
  );
}

function SubjectDialog({ subject, onClose, onSave }: { subject: string; onClose: () => void; onSave: (s: string) => Promise<void> }) {
  const [value, setValue] = useState(subject);
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent title="Subject">
        <form
          className="grid gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            await onSave(value);
            setBusy(false);
            onClose();
          }}
        >
          <Input value={value} onChange={(e) => setValue(e.target.value)} maxLength={300} required aria-label="Subject" autoFocus />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || !value.trim()}>
              {busy && <Loader2 className="animate-spin" aria-hidden />} Save
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
