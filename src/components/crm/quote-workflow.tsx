"use client";

import { AlertTriangle, BellRing, Check, CheckCircle2, Clock, Copy, Download, FileText, Link2, Link2Off, Loader2, Mail, MessageCircle, RotateCcw, Send, ShieldCheck, Undo2, XCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { backToDraft, decideApproval, quoteLink, quoteWorkflowNow, recordReminder, requestApproval, revokeQuoteLink, sendQuote, shareQuote } from "@/app/(app)/crm/quotes/send-actions";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { maltaWhen } from "@/lib/crm";
import type { QuoteSending } from "@/lib/data/quotes";
import {
  APPROVAL_STATUS_LABEL,
  expiryState,
  REMINDER_CHANNEL_LABEL,
  REMINDER_CHANNELS,
  REVISION_STATUS_LABEL,
  reasonText,
  SEND_CHANNEL_LABEL,
  shareMessage,
  whatsappLink,
  workingDaysAfter,
  type ReminderChannel,
  type SendChannel,
  type Workflow,
} from "@/lib/quote-send";
import { cn } from "@/lib/utils";

const dmy = (iso: string | null) => (iso ? new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "—");

type Props = {
  quote: { id: string; number: number; title: string; status: string };
  revision: { id: string; rev: string; valid_until: string | null };
  ref_: string;
  sending: QuoteSending | null;
  /** Save any pending change first; returns the revision's version now (for the approval check). */
  flush: () => Promise<number>;
  dirty: boolean;
  nowMs: number;
  /** Goes up after each autosave: the approval reasons are asked for again (the database works them out). */
  savedTick: number;
};

/**
 * The approval and sending step of a quote (Prompt 25B). Everything shown comes from the database
 * (quote_workflow): whether approval is needed (rule names, never amounts), who may decide, and whether
 * sending is switched on. Sent revisions never change; a new revision is made to change anything.
 */
export function QuoteWorkflow({ quote, revision, ref_, sending, flush, dirty, nowMs, savedTick }: Props) {
  const router = useRouter();
  const { confirm, dialog: confirmDialog } = useConfirm();
  const [busy, setBusy] = useState<string | null>(null);
  const [fresh, setFresh] = useState<{ tick: number; w: Workflow } | null>(null);
  useEffect(() => {
    if (!savedTick || !sending?.workflow) return;
    let live = true;
    const t = setTimeout(async () => {
      const r = await quoteWorkflowNow(revision.id);
      if (live && r.ok && r.data) setFresh({ tick: savedTick, w: r.data });
    }, 400);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [savedTick, revision.id, sending?.workflow]);
  const [dialog, setDialog] = useState<null | "request" | "approved" | "changes_requested" | "rejected" | "back" | "send" | "share" | "remind">(null);

  if (!sending || !sending.workflow) {
    return (
      <div className="mb-4 rounded-xl border border-dashed p-3 text-sm text-muted-foreground" data-workflow="pre-0081">
        Approval, the PDF and sending to the client come with database update 0081.
      </div>
    );
  }
  const w = fresh?.w ?? sending.workflow;
  const a = w.approval;
  const needsApproval = w.reasons.length > 0;
  const expiry = w.status === "sent" ? expiryState(revision.valid_until, nowMs) : null;
  const sendable = w.status === "approved" || (w.status === "draft" && !needsApproval);

  async function run<T>(key: string, fn: () => Promise<{ ok: boolean; error?: string; data?: T }>, ok?: string) {
    setBusy(key);
    const r = await fn();
    setBusy(null);
    if (!r.ok) {
      toast.error(r.error ?? "That didn't work");
      return null;
    }
    if (ok) toast.success(ok);
    router.refresh();
    return r;
  }

  const tone = w.status === "sent" ? (expiry === "expired" ? "warn" : "ok") : w.status === "approved" ? "ok" : w.status === "pending_approval" ? "info" : "plain";

  return (
    <section
      aria-label="Approval and sending"
      data-workflow={w.status}
      className={cn(
        "mb-4 grid gap-3 rounded-2xl border p-4",
        tone === "ok" && "border-emerald-300 bg-emerald-50/60 dark:bg-emerald-950/30",
        tone === "warn" && "border-amber-300 bg-amber-50/60 dark:bg-amber-950/30",
        tone === "info" && "border-sky-300 bg-sky-50/60 dark:bg-sky-950/30",
        tone === "plain" && "bg-card",
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2 font-semibold">
            {w.status === "sent" ? <Send className="size-4" aria-hidden /> : w.status === "approved" ? <CheckCircle2 className="size-4 text-emerald-700" aria-hidden /> : w.status === "pending_approval" ? <Clock className="size-4" aria-hidden /> : <FileText className="size-4" aria-hidden />}
            Rev {revision.rev}: {REVISION_STATUS_LABEL[w.status]}
            {expiry === "expired" && <span className="rounded-full bg-amber-200 px-2 py-0.5 text-xs text-amber-900">Expired {dmy(revision.valid_until)}</span>}
            {expiry === "soon" && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-900">Valid until {dmy(revision.valid_until)}</span>}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            {w.status === "draft" && (needsApproval ? `Needs approval before sending: ${reasonText(w.reasons)}.` : "No approval needed with the current prices.")}
            {w.status === "pending_approval" && a && `Asked by ${a.requested_by ?? "someone"} ${maltaWhen(a.requested_at)} — ${reasonText(a.reasons)}. Locked until it's decided.`}
            {w.status === "approved" && a && `Approved by ${a.decided_by ?? "an approver"} ${a.decided_at ? maltaWhen(a.decided_at) : ""}${a.decision_note ? ` — “${a.decision_note}”` : ""}. Locked: ready to send.`}
            {w.status === "sent" && w.sent && (
              <>
                Sent {maltaWhen(w.sent.at)}
                {w.sent.by ? ` by ${w.sent.by}` : ""}.{" "}
                {w.link ? (w.link.first_viewed_at ? `The client opened it ${w.link.view_count} time${w.link.view_count === 1 ? "" : "s"} (last ${maltaWhen(w.link.last_viewed_at!)}).` : "Not opened by the client yet.") : "The client's link is turned off."}
                {sending.lastRemindedAt && ` Last reminder ${maltaWhen(sending.lastRemindedAt)}.`}
              </>
            )}
            {w.status === "superseded" && "Replaced by a later revision."}
          </p>
          {w.status === "draft" && a && (a.status === "rejected" || a.status === "changes_requested") && (
            <p className="mt-2 rounded-lg border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
              <strong>{APPROVAL_STATUS_LABEL[a.status]}</strong> by {a.decided_by ?? "an approver"}
              {a.decided_at ? ` ${maltaWhen(a.decided_at)}` : ""}: “{a.decision_note}”
            </p>
          )}
          {w.self_approval && (
            <p className="mt-2 text-sm text-muted-foreground">
              <ShieldCheck className="mr-1 inline size-4" aria-hidden />
              You asked for or edited this revision, so someone else has to approve it.
            </p>
          )}
          {sendable && w.blockers.length > 0 && w.may.send && (
            <ul className="mt-2 grid gap-1 text-sm text-amber-900 dark:text-amber-200" data-blockers>
              {w.blockers.map((b) => (
                <li key={b} className="flex gap-2">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden /> {b}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {w.may.pdf && (
            <Button asChild variant="outline" className="h-11">
              <a href={`/api/quotes/pdf/${revision.id}`} target="_blank" rel="noopener">
                <FileText aria-hidden /> {w.status === "sent" ? "PDF as sent" : "Preview PDF"}
              </a>
            </Button>
          )}
          {w.may.request && needsApproval && (
            <Button className="h-11" disabled={!!busy} onClick={() => setDialog("request")}>
              <ShieldCheck aria-hidden /> Ask for approval
            </Button>
          )}
          {w.may.decide && (
            <>
              <Button className="h-11" disabled={!!busy} onClick={() => setDialog("approved")}>
                <Check aria-hidden /> Approve
              </Button>
              <Button variant="outline" className="h-11" disabled={!!busy} onClick={() => setDialog("changes_requested")}>
                <Undo2 aria-hidden /> Ask for changes
              </Button>
              <Button variant="outline" className="h-11 text-destructive" disabled={!!busy} onClick={() => setDialog("rejected")}>
                <XCircle aria-hidden /> Reject
              </Button>
            </>
          )}
          {w.may.back_to_draft && (
            <Button variant="outline" className="h-11" disabled={!!busy} onClick={() => setDialog("back")}>
              <RotateCcw aria-hidden /> {w.status === "pending_approval" && a?.mine ? "Take back" : "Back to draft"}
            </Button>
          )}
          {w.may.send && sendable && (
            <Button className="h-11" disabled={!!busy || w.blockers.length > 0} onClick={() => setDialog("send")} data-send>
              <Send aria-hidden /> Send to client
            </Button>
          )}
          {w.may.share && (
            <>
              <Button className="h-11" disabled={!!busy} onClick={() => setDialog("share")}>
                <Send aria-hidden /> Share again
              </Button>
              {w.link && (
                <Button
                  variant="outline"
                  className="h-11"
                  disabled={!!busy}
                  onClick={async () => {
                    const r = await quoteLink(revision.id);
                    if (!r.ok || !r.data) return void toast.error(r.ok ? "No link" : r.error);
                    try {
                      await navigator.clipboard.writeText(r.data.url);
                      toast.success("Link copied");
                    } catch {
                      window.prompt("Copy the link", r.data.url);
                    }
                  }}
                >
                  <Copy aria-hidden /> Copy link
                </Button>
              )}
              {w.link && (
                <Button
                  variant="ghost"
                  className="h-11"
                  disabled={!!busy}
                  onClick={async () => {
                    if (!(await confirm("Turn off the client's link?", { body: "Anyone with the link will see “This link isn't available”. Sharing again makes a new link.", confirmLabel: "Turn off" }))) return;
                    await run("revoke", () => revokeQuoteLink({ revision_id: revision.id }), "Link turned off");
                  }}
                >
                  <Link2Off aria-hidden /> Turn off link
                </Button>
              )}
            </>
          )}
          {w.may.remind && w.status === "sent" && sending.answer !== "accepted" && sending.answer !== "declined" && (
            <Button variant="outline" className="h-11" disabled={!!busy} onClick={() => setDialog("remind")}>
              <BellRing aria-hidden /> I reminded the client
            </Button>
          )}
        </div>
      </div>

      {sending.sends.length > 0 && (
        <details className="text-sm">
          <summary className="flex min-h-11 cursor-pointer items-center text-muted-foreground">Sent and shared ({sending.sends.length})</summary>
          <ul className="grid gap-1 pb-1">
            {sending.sends.map((s) => (
              <li key={s.id} className="flex flex-wrap gap-x-2">
                <span className="font-medium">{SEND_CHANNEL_LABEL[s.channel as SendChannel] ?? s.channel}</span>
                {s.recipient_name && <span>to {s.recipient_name}</span>}
                {s.recipient_email && <span className="text-muted-foreground">{s.recipient_email}</span>}
                <span className="text-muted-foreground">{maltaWhen(s.sent_at)}</span>
                {s.email_status === "failed" && <span className="text-destructive">— email failed{s.email_error ? `: ${s.email_error}` : ""}</span>}
                {s.email_status === "sent" && <span className="text-emerald-700">— emailed</span>}
              </li>
            ))}
          </ul>
        </details>
      )}

      {(dialog === "request" || dialog === "back") && (
        <NoteDialog
          title={dialog === "request" ? `Ask for approval of ${ref_} rev ${revision.rev}` : "Back to draft"}
          description={
            dialog === "request"
              ? `It needs approval because ${reasonText(w.reasons)}. Approvers with the right are told (without amounts if they can't see prices). It is locked until someone decides.`
              : "It unlocks for editing. An approval asked for or given is cancelled and will be needed again."
          }
          label="Note (optional)"
          required={false}
          confirmLabel={dialog === "request" ? "Ask for approval" : "Back to draft"}
          busy={!!busy}
          onCancel={() => setDialog(null)}
          onConfirm={async (note) => {
            if (dialog === "request") {
              if (dirty) toast.message("Saving your last change first…");
              const version = await flush();
              if ((await run("request", () => requestApproval({ revision_id: revision.id, version, note }), "Approval asked for"))) setDialog(null);
            } else if (await run("back", () => backToDraft({ revision_id: revision.id, note }), "Back to draft")) setDialog(null);
          }}
        />
      )}
      {(dialog === "approved" || dialog === "changes_requested" || dialog === "rejected") && a && (
        <NoteDialog
          title={dialog === "approved" ? `Approve ${ref_} rev ${revision.rev}?` : dialog === "rejected" ? "Reject" : "Ask for changes"}
          description={
            dialog === "approved"
              ? `Asked for because ${reasonText(a.reasons)}. Check the lines and the PDF preview first — once approved it can be sent as it is.`
              : dialog === "rejected"
                ? "The quote goes back to draft. Say why — the person who asked is told."
                : "The quote goes back to draft for them to change. Say what to change."
          }
          label={dialog === "approved" ? "Note (optional)" : "Why"}
          required={dialog !== "approved"}
          confirmLabel={dialog === "approved" ? "Approve" : dialog === "rejected" ? "Reject" : "Ask for changes"}
          busy={!!busy}
          onCancel={() => setDialog(null)}
          onConfirm={async (note) => {
            const ok = await run("decide", () => decideApproval({ approval_id: a.id, decision: dialog, note }), dialog === "approved" ? "Approved" : "Sent back to draft");
            if (ok) setDialog(null);
          }}
        />
      )}
      {(dialog === "send" || dialog === "share") && (
        <SendDialog
          mode={dialog}
          quote={quote}
          revision={revision}
          ref_={ref_}
          recipients={sending.recipients}
          nowMs={nowMs}
          onClose={() => {
            setDialog(null);
            router.refresh();
          }}
        />
      )}
      {dialog === "remind" && <RemindDialog quoteId={quote.id} onClose={() => setDialog(null)} onDone={() => router.refresh()} />}
      {confirmDialog}
    </section>
  );
}

function NoteDialog({
  title,
  description,
  label,
  required,
  confirmLabel,
  busy,
  onCancel,
  onConfirm,
}: {
  title: string;
  description: string;
  label: string;
  required: boolean;
  confirmLabel: string;
  busy: boolean;
  onCancel: () => void;
  onConfirm: (note: string) => void;
}) {
  const [note, setNote] = useState("");
  const short = required && note.trim().length < 3;
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onCancel()}>
      <DialogContent title={title} description={description}>
        <FormField id="wf-note" label={label} error={required && note.length > 0 && short ? "Say why (a few words at least)" : undefined}>
          <Textarea rows={3} value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} className="text-base md:text-sm" />
        </FormField>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" className="h-11" onClick={onCancel} disabled={busy}>
            Cancel
          </Button>
          <Button className="h-11" disabled={busy || short} onClick={() => onConfirm(note.trim())}>
            {busy && <Loader2 className="animate-spin" aria-hidden />} {confirmLabel}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

type Recipient = QuoteSending["recipients"][number];

function SendDialog({
  mode,
  quote,
  revision,
  ref_,
  recipients,
  nowMs,
  onClose,
}: {
  mode: "send" | "share";
  quote: Props["quote"];
  revision: Props["revision"];
  ref_: string;
  recipients: Recipient[];
  nowMs: number;
  onClose: () => void;
}) {
  const first = recipients.find((r) => r.email) ?? recipients[0] ?? null;
  const [channel, setChannel] = useState<SendChannel>(first?.email ? "email" : "whatsapp");
  const [who, setWho] = useState(first?.id ?? "");
  const pick = recipients.find((r) => r.id === who) ?? null;
  const [name, setName] = useState(first?.name ?? "");
  const [email, setEmail] = useState(first?.email ?? "");
  const [phone, setPhone] = useState(first?.phone ?? "");
  const [message, setMessage] = useState(() => shareMessage({ ref: ref_, rev: revision.rev, title: quote.title, contactName: first?.name, validUntil: revision.valid_until, url: "{link}" }));
  const [followUp, setFollowUp] = useState(() => workingDaysAfter(nowMs, 3));
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<null | { url: string; message: string; emailed: boolean | null; emailError?: string; pdfHref: string }>(null);

  function choose(id: string) {
    setWho(id);
    const r = recipients.find((x) => x.id === id);
    if (!r) return;
    setName(r.name ?? "");
    setEmail(r.email ?? "");
    setPhone(r.phone ?? "");
    setMessage((m) => m.replace(/^(Dear [^,\n]*,|Hello,)/, r.name?.trim() ? `Dear ${r.name.trim().split(/\s+/)[0]},` : "Hello,"));
  }

  async function go() {
    setBusy(true);
    const input = { revision_id: revision.id, channel, name: name.trim() || undefined, email: channel === "email" ? email.trim() : "", message: message.trim() };
    const r = mode === "send" ? await sendQuote({ ...input, follow_up: followUp || null }) : await shareQuote(input);
    setBusy(false);
    if (!r.ok || !r.data) return void toast.error(r.ok ? "That didn't work" : r.error);
    const msg = r.data.message.includes(r.data.url) ? r.data.message : `${r.data.message}\n\n${r.data.url}`;
    setDone({ ...r.data, message: msg });
    if (channel === "email") {
      if (r.data.emailed) toast.success(`Emailed to ${email.trim()}`);
      else toast.error(r.data.emailError ?? "The email didn't go — copy the link instead");
    } else toast.success(mode === "send" ? `${ref_} rev ${revision.rev} is sent and locked` : "Ready to share");
  }

  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`${what} copied`);
    } catch {
      window.prompt(`Copy the ${what.toLowerCase()}`, text);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent
        className="max-w-lg"
        title={done ? (mode === "send" ? "Sent" : "Shared") : mode === "send" ? `Send ${ref_} rev ${revision.rev}` : `Share ${ref_} rev ${revision.rev} again`}
        description={
          done
            ? "The client's link shows this revision exactly as sent, with the PDF."
            : mode === "send"
              ? "Sending makes the PDF, stores it and locks this revision — to change anything later you make a new revision. The opportunity moves to Quoted."
              : "The same PDF and link as before."
        }
      >
        {done ? (
          <div className="grid gap-3" data-sent>
            <div className="flex items-center gap-2 rounded-xl border bg-muted/40 p-2">
              <Link2 className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              <span className="min-w-0 flex-1 truncate text-sm" data-link>
                {done.url}
              </span>
              <Button size="sm" variant="outline" className="h-11" onClick={() => copy(done.url, "Link")}>
                <Copy aria-hidden /> Copy
              </Button>
            </div>
            {channel === "whatsapp" && (
              <Button asChild className="h-11">
                <a href={whatsappLink(done.message, phone)} target="_blank" rel="noopener noreferrer">
                  <MessageCircle aria-hidden /> Open WhatsApp
                </a>
              </Button>
            )}
            {(channel === "download" || channel === "link") && (
              <Button asChild variant={channel === "download" ? "default" : "outline"} className="h-11">
                <a href={done.pdfHref} target="_blank" rel="noopener">
                  <Download aria-hidden /> Download the PDF
                </a>
              </Button>
            )}
            {channel !== "email" && (
              <Button variant="outline" className="h-11" onClick={() => copy(done.message, "Message")}>
                <Copy aria-hidden /> Copy the message with the link
              </Button>
            )}
            {channel === "email" && done.emailed === false && <p className="text-sm text-destructive">{done.emailError ?? "The email didn't go."} Copy the link or use WhatsApp instead.</p>}
            <div className="flex justify-end">
              <Button className="h-11" onClick={onClose}>
                Done
              </Button>
            </div>
          </div>
        ) : (
          <div className="grid gap-4">
            <div role="radiogroup" aria-label="How" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {(["email", "whatsapp", "link", "download"] as const).map((c) => (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={channel === c}
                  onClick={() => setChannel(c)}
                  className={cn("flex h-11 items-center justify-center gap-1.5 rounded-xl border text-sm font-medium", channel === c ? "border-primary bg-primary/10 text-primary" : "hover:bg-muted")}
                >
                  {c === "email" ? <Mail className="size-4" aria-hidden /> : c === "whatsapp" ? <MessageCircle className="size-4" aria-hidden /> : c === "link" ? <Link2 className="size-4" aria-hidden /> : <Download className="size-4" aria-hidden />}
                  {SEND_CHANNEL_LABEL[c]}
                </button>
              ))}
            </div>
            {recipients.length > 0 && (
              <FormField id="send-who" label="To">
                <NativeSelect value={who} onChange={(e) => choose(e.target.value)} className="h-11 text-base md:text-sm">
                  <option value="">Someone else</option>
                  {recipients.map((r) => (
                    <option key={r.id} value={r.id}>
                      {[r.name, r.email ?? r.phone].filter(Boolean).join(" · ")}
                    </option>
                  ))}
                </NativeSelect>
              </FormField>
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField id="send-name" label="Name">
                <Input value={name} maxLength={160} onChange={(e) => setName(e.target.value)} className="h-11 text-base md:text-sm" />
              </FormField>
              {channel === "email" ? (
                <FormField id="send-email" label="Email">
                  <Input type="email" inputMode="email" value={email} maxLength={254} onChange={(e) => setEmail(e.target.value)} className="h-11 text-base md:text-sm" />
                </FormField>
              ) : channel === "whatsapp" ? (
                <FormField id="send-phone" label="Mobile (optional)" hint="Or pick the chat in WhatsApp">
                  <Input type="tel" inputMode="tel" value={phone} maxLength={30} onChange={(e) => setPhone(e.target.value)} className="h-11 text-base md:text-sm" />
                </FormField>
              ) : null}
            </div>
            {channel !== "download" && (
              <FormField id="send-message" label="Message" hint="{link} is replaced by the client's link. Amounts stay in the PDF.">
                <Textarea rows={7} value={message} maxLength={4000} onChange={(e) => setMessage(e.target.value)} className="text-base md:text-sm" />
              </FormField>
            )}
            {mode === "send" && (
              <FormField id="send-follow" label="Follow up on" hint="Becomes the opportunity's next action (3 working days by default)">
                <Input type="date" value={followUp} onChange={(e) => setFollowUp(e.target.value)} className="h-11 text-base md:text-sm" />
              </FormField>
            )}
            {pick && channel === "email" && !pick.email && <p className="text-sm text-amber-800">{pick.name ?? "This contact"} has no email — type one or use WhatsApp.</p>}
            <div className="flex justify-end gap-2">
              <Button variant="ghost" className="h-11" onClick={onClose} disabled={busy}>
                Cancel
              </Button>
              <Button className="h-11" disabled={busy || (channel === "email" && !email.trim())} onClick={go} data-send-confirm>
                {busy ? <Loader2 className="animate-spin" aria-hidden /> : channel === "email" ? <Mail aria-hidden /> : <Send aria-hidden />}
                {mode === "send" ? (channel === "email" ? "Send email" : "Send and lock") : channel === "email" ? "Send email" : "Share"}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function RemindDialog({ quoteId, onClose, onDone }: { quoteId: string; onClose: () => void; onDone: () => void }) {
  const [channel, setChannel] = useState<ReminderChannel>("phone");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent title="I reminded the client" description="Recorded in the quote's history. The reminder in Today and My Work goes quiet for 3 days.">
        <FormField id="rem-how" label="How">
          <NativeSelect value={channel} onChange={(e) => setChannel(e.target.value as ReminderChannel)} className="h-11 text-base md:text-sm">
            {REMINDER_CHANNELS.map((c) => (
              <option key={c} value={c}>
                {REMINDER_CHANNEL_LABEL[c]}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <FormField id="rem-note" label="What they said (optional)">
          <Textarea rows={3} value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} className="text-base md:text-sm" />
        </FormField>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" className="h-11" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button
            className="h-11"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              const r = await recordReminder({ quote_id: quoteId, channel, note });
              setBusy(false);
              if (!r.ok) return void toast.error(r.error);
              toast.success("Reminder recorded");
              onDone();
              onClose();
            }}
          >
            {busy && <Loader2 className="animate-spin" aria-hidden />} Save
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

