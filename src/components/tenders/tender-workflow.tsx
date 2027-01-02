"use client";

import { Check, ClipboardCheck, Download, FileText, Globe, Loader2, Lock, Paperclip, Pencil, Plus, Send, Trash2, Trophy, Undo2, X } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";
import { toast } from "sonner";
import {
  addChecklistItem,
  applyChecklist,
  convertTender,
  deleteChecklistItem,
  deleteClarification,
  deleteMessage,
  messageUploadTicket,
  postMessage,
  recordOutcome,
  registerMessageFile,
  saveClarification,
  signOff,
  submitTender,
  tickChecklist,
} from "@/app/(app)/tenders/workflow-actions";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { keptMentions, MentionBox, MentionText, type MentionPerson } from "@/components/ui/mention-box";
import { NativeSelect } from "@/components/ui/native-select";
import { StatusBadge } from "@/components/ui/status-badge";
import { Textarea } from "@/components/ui/textarea";
import { isoToMaltaLocal } from "@/lib/crm";
import type { TenderPage, Workflow } from "@/lib/data/tenders";
import { euro } from "@/lib/opportunities";
import { TONE } from "@/lib/status";
import { createClient } from "@/lib/supabase/client";
import {
  checklistProgress,
  CLARIFICATION_LABEL,
  CLARIFICATION_STATUSES,
  CLARIFICATION_TONE,
  clarificationDue,
  OUTCOME_REASON_LABEL,
  OUTCOME_REASONS,
  submittedLate,
  when,
  type Clarification,
  type Outcome,
} from "@/lib/tenders";
import { cn } from "@/lib/utils";

type Res = { ok: boolean; error?: string; message?: string };
type Run = (key: string, fn: () => Promise<Res>) => Promise<boolean>;
type Props = { data: TenderPage; workflow: Workflow; me: string; staff: boolean; nowMs: number; busy: string | null; run: Run; name: (id: string | null) => string };
const MAX_FILE = 52_428_800;

function Section({ title, children, action, id, className }: { title: string; children: React.ReactNode; action?: React.ReactNode; id: string; className?: string }) {
  return (
    <section id={id} className={cn("grid min-w-0 content-start gap-3 rounded-xl border bg-card p-4", className)} aria-labelledby={`${id}-h`} data-tender-section={id}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={`${id}-h`} className="font-semibold">
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function VisibilityTag({ v }: { v: string }) {
  return v === "shared" ? (
    <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900 dark:bg-amber-950 dark:text-amber-200" data-visibility="shared">
      <Globe className="size-3" aria-hidden /> Shared with partners
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground" data-visibility="internal">
      <Lock className="size-3" aria-hidden /> Internal
    </span>
  );
}

/** Internal (Orion) or shared with the JV / external people on the tender. External people only ever post shared. */
function VisibilityPicker({ value, onChange, name }: { value: "internal" | "shared"; onChange: (v: "internal" | "shared") => void; name: string }) {
  return (
    <fieldset className="flex flex-wrap gap-2" data-visibility-picker>
      <legend className="sr-only">Who sees it</legend>
      {(["internal", "shared"] as const).map((v) => (
        <label
          key={v}
          className={cn(
            "flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm",
            value === v ? "border-primary bg-primary/5 font-medium text-primary" : "text-muted-foreground",
          )}
        >
          <input type="radio" name={name} className="size-4" checked={value === v} onChange={() => onChange(v)} />
          {v === "internal" ? <Lock className="size-4" aria-hidden /> : <Globe className="size-4" aria-hidden />}
          {v === "internal" ? "Internal — Orion only" : "Shared with partners"}
        </label>
      ))}
    </fieldset>
  );
}

// ------------------------------------------------------------------ Messages
export function Messages({ data, workflow, me, busy, run, name }: Props) {
  const { tender: t, rights } = data;
  const internal = rights.internal !== false;
  const [body, setBody] = useState("");
  const [visibility, setVisibility] = useState<"internal" | "shared">(internal ? "internal" : "shared");
  const [picked, setPicked] = useState<MentionPerson[]>([]);
  const [files, setFiles] = useState<File[]>([]);
  const [sending, setSending] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const { confirm, dialog } = useConfirm();
  // Only people who could read the message may be tagged in it.
  const people = (visibility === "shared" ? workflow.mentionable.shared : workflow.mentionable.internal).filter((p) => p.id !== me);
  const filesFor = (id: string) => data.files.filter((f) => f.message_id === id);

  const send = async () => {
    if (!body.trim()) return void toast.error("Write the message");
    const big = files.find((f) => f.size > MAX_FILE);
    if (big) return void toast.error(`${big.name}: files up to 50 MB`);
    setSending(true);
    const mentions = keptMentions(body, picked).filter((id) => people.some((p) => p.id === id));
    const res = await postMessage({ tender_id: t.id, body, visibility, mentions });
    if (!res.ok || !res.data) {
      setSending(false);
      return void toast.error(res.ok ? "Couldn't send" : res.error);
    }
    const id = res.data.id;
    for (const file of files) {
      const ticket = await messageUploadTicket(t.id, id, file.name);
      if (!ticket.ok || !ticket.data) {
        toast.error(ticket.ok ? "Couldn't start the upload" : ticket.error);
        continue;
      }
      const up = await createClient().storage.from("tenders").uploadToSignedUrl(ticket.data.path, ticket.data.token, file, { contentType: file.type || "application/octet-stream" });
      if (up.error) {
        toast.error(`${file.name}: ${up.error.message}`);
        continue;
      }
      const reg = await registerMessageFile({ tender_id: t.id, message_id: id, storage_path: ticket.data.path, file_name: file.name.slice(0, 255), mime_type: file.type || null, size_bytes: file.size });
      if (!reg.ok) toast.error(reg.error);
    }
    setSending(false);
    setBody("");
    setPicked([]);
    setFiles([]);
    if (input.current) input.current.value = "";
    await run("msg-done", async () => ({ ok: true, message: visibility === "shared" ? "Sent — partners can see it" : "Sent" }));
  };

  return (
    <Section id="messages" title={workflow.messages.length ? `Messages (${workflow.messages.length})` : "Messages"} className="lg:col-span-2">
      <p className="text-xs text-muted-foreground">
        {internal
          ? "Internal messages are for Orion only. Shared ones are also seen by the JV / external partners on this tender. Type @ to tag someone."
          : "Your messages are seen by Orion and the other partners on this tender. Type @ to tag someone."}
      </p>
      <ol className="grid gap-2" data-message-list>
        {workflow.messages.length === 0 && <li className="text-sm text-muted-foreground">No messages yet.</li>}
        {workflow.messages.map((m) => (
          <li
            key={m.id}
            className={cn("grid min-w-0 gap-1 rounded-lg p-3", m.visibility === "shared" ? "border border-amber-200 bg-amber-50/60 dark:border-amber-900 dark:bg-amber-950/40" : "bg-muted/50")}
            data-tender-message={m.visibility}
          >
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span className="font-medium text-foreground">{name(m.author_id)}</span>
              <span>{when(m.created_at)}</span>
              {internal && <VisibilityTag v={m.visibility} />}
            </div>
            <MentionText text={m.body} people={workflow.mentionable.internal.concat(workflow.mentionable.shared)} />
            {filesFor(m.id).length > 0 && (
              <ul className="grid gap-1">
                {filesFor(m.id).map((f) => (
                  <li key={f.id}>
                    {rights.download ? (
                      <a href={`/api/tenders/files/${f.id}`} className="inline-flex min-h-11 items-center gap-2 break-all text-sm text-primary underline-offset-2 hover:underline" data-message-file>
                        <Paperclip className="size-4 shrink-0" aria-hidden /> {f.file_name}
                      </a>
                    ) : (
                      <span className="inline-flex min-h-11 items-center gap-2 break-all text-sm text-muted-foreground">
                        <Paperclip className="size-4 shrink-0" aria-hidden /> {f.file_name} · no download access
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {(m.author_id === me || rights.remove) && (
              <Button
                variant="ghost"
                size="sm"
                className="justify-self-end"
                aria-label="Delete message"
                disabled={busy === m.id}
                onClick={async () => {
                  if (await confirm("Delete this message?", { body: "Its attachments go too. The audit log keeps a record." })) await run(m.id, () => deleteMessage(t.id, m.id));
                }}
              >
                <Trash2 aria-hidden />
              </Button>
            )}
          </li>
        ))}
      </ol>
      <form
        className="grid gap-2 rounded-lg border p-3"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
        data-message-form
      >
        {internal && <VisibilityPicker value={visibility} onChange={setVisibility} name="msg-visibility" />}
        <MentionBox
          rows={3}
          maxLength={4000}
          value={body}
          onValueChange={setBody}
          people={people}
          onPick={(p) => setPicked((x) => (x.some((y) => y.id === p.id) ? x : [...x, p]))}
          placeholder={visibility === "shared" ? "A message partners will see too" : "A message for the Orion team on this tender"}
          aria-label="Message"
          data-message-body
        />
        {files.length > 0 && (
          <ul className="grid gap-1 text-sm">
            {files.map((f, i) => (
              <li key={i} className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-2 break-all">
                  <Paperclip className="size-4 shrink-0" aria-hidden /> {f.name}
                </span>
                <Button type="button" variant="ghost" size="sm" aria-label={`Don't attach ${f.name}`} onClick={() => setFiles((x) => x.filter((_, j) => j !== i))}>
                  <X aria-hidden />
                </Button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap gap-2">
          <input ref={input} type="file" multiple hidden onChange={(e) => setFiles((x) => [...x, ...Array.from(e.target.files ?? [])].slice(0, 10))} data-message-file-input />
          <Button type="button" variant="outline" onClick={() => input.current?.click()} disabled={sending}>
            <Paperclip aria-hidden /> Attach
          </Button>
          <Button type="submit" disabled={sending || !body.trim()} data-message-send>
            {sending ? <Loader2 className="animate-spin" aria-hidden /> : <Send aria-hidden />} Send
          </Button>
        </div>
      </form>
      {dialog}
    </Section>
  );
}

// ------------------------------------------------------------------ Clarifications
export function Clarifications({ data, workflow, me, nowMs, busy, run, name }: Props) {
  const { tender: t, rights } = data;
  const internal = rights.internal !== false;
  const [editing, setEditing] = useState<Clarification | "new" | null>(null);
  const { confirm, dialog } = useConfirm();
  const list = workflow.clarifications;
  const open = list.filter((c) => c.status === "draft" || c.status === "asked").length;
  // 24E: after the authority's clarification deadline no new question can be asked — say so, don't offer it.
  const closed = !!t.clarification_deadline && Date.parse(t.clarification_deadline) <= nowMs;
  return (
    <Section
      id="clarifications"
      title={list.length ? `Clarifications (${open} open)` : "Clarifications"}
      action={
        rights.edit && internal && (
          <Button variant="outline" size="sm" onClick={() => setEditing("new")} disabled={closed} aria-describedby={closed ? "clar-closed" : undefined} title={closed ? "Clarifications are closed" : undefined} data-clar-add={closed ? "closed" : "open"}>
            <Plus aria-hidden /> Question
          </Button>
        )
      }
    >
      <p className="text-xs text-muted-foreground" id="clar-closed">
        Questions for the contracting authority, asked through e-PPS.{" "}
        {t.clarification_deadline ? (closed ? <b className="font-medium text-foreground">Clarifications closed {when(t.clarification_deadline)} — new questions can&apos;t be asked; you can still record answers.</b> : `Clarifications close ${when(t.clarification_deadline)}.`) : ""}
      </p>
      {list.length === 0 && <p className="text-sm text-muted-foreground">No questions yet.</p>}
      <ol className="grid gap-2">
        {list.map((c) => {
          const due = clarificationDue(c, nowMs);
          const mayEdit = internal && (rights.edit || c.owner_id === me);
          return (
            <li key={c.id} className="grid min-w-0 gap-1 rounded-lg border p-3 text-sm" data-clarification={c.status}>
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">Q{c.number}</span>
                <StatusBadge label={CLARIFICATION_LABEL[c.status]} tone={TONE[CLARIFICATION_TONE[c.status]]} srPrefix="Status" />
                {internal && <VisibilityTag v={c.visibility} />}
                {due && (
                  <span className="text-xs font-medium text-red-700 dark:text-red-300" data-clar-due={due}>
                    {due === "late" ? "Ask-by date passed" : "Ask soon"}
                  </span>
                )}
              </div>
              <p className="whitespace-pre-wrap break-words">{c.question}</p>
              {c.answer && (
                <p className="whitespace-pre-wrap break-words rounded-md bg-muted/60 p-2">
                  <span className="font-medium">Answer: </span>
                  {c.answer}
                </p>
              )}
              <p className="text-xs text-muted-foreground">
                {c.owner_id ? `Owner ${name(c.owner_id)}` : "No owner"}
                {c.deadline ? ` · ask by ${when(c.deadline)}` : ""}
                {c.asked_at ? ` · asked ${when(c.asked_at)}` : ""}
                {c.answered_at ? ` · answered ${when(c.answered_at)}` : ""}
              </p>
              {mayEdit && (
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" size="sm" onClick={() => setEditing(c)} data-clar-edit>
                    <Pencil aria-hidden /> {c.status === "asked" ? "Add the answer" : "Change"}
                  </Button>
                  {rights.edit && (
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Remove Q${c.number}`}
                      disabled={busy === c.id}
                      onClick={async () => {
                        if (await confirm(`Remove Q${c.number}?`, { body: "The audit log keeps a record." })) await run(c.id, () => deleteClarification(t.id, c.id));
                      }}
                    >
                      <Trash2 aria-hidden />
                    </Button>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ol>
      {editing && (
        <ClarificationDialog
          tenderId={t.id}
          clar={editing === "new" ? null : editing}
          deadline={t.clarification_deadline}
          people={workflow.mentionable.internal}
          ownerOnly={!rights.edit}
          onClose={() => setEditing(null)}
          run={run}
        />
      )}
      {dialog}
    </Section>
  );
}

function ClarificationDialog({
  tenderId,
  clar,
  deadline,
  people,
  ownerOnly,
  onClose,
  run,
}: {
  tenderId: string;
  clar: Clarification | null;
  deadline: string | null;
  people: { id: string; name: string }[];
  ownerOnly: boolean;
  onClose: () => void;
  run: Run;
}) {
  const [v, setV] = useState({
    question: clar?.question ?? "",
    answer: clar?.answer ?? "",
    deadline: isoToMaltaLocal(clar ? clar.deadline : deadline),
    owner_id: clar?.owner_id ?? "",
    status: clar?.status ?? "draft",
    visibility: (clar?.visibility ?? "internal") as "internal" | "shared",
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof v, x: string) => setV((o) => ({ ...o, [k]: x }));
  const save = async () => {
    setBusy(true);
    let failed: string | null = null;
    const ok = await run("clar", async () => {
      const res = await saveClarification({ id: clar?.id, tender_id: tenderId, ...v });
      if (!res.ok) failed = res.error;
      return res.ok ? res : { ok: true };
    });
    setBusy(false);
    if (failed) return setError(failed);
    if (ok) onClose();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={clar ? `Q${clar.number}` : "New clarification"} description="Asked through e-PPS — record it here so the team can follow it.">
        <label className="grid gap-1 text-sm font-medium">
          Question *
          <Textarea rows={3} maxLength={4000} value={v.question} onChange={(e) => set("question", e.target.value)} disabled={ownerOnly} data-clar-question />
        </label>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="grid gap-1 text-sm font-medium">
            Status
            <NativeSelect value={v.status} onChange={(e) => set("status", e.target.value)} data-clar-status>
              {CLARIFICATION_STATUSES.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </NativeSelect>
          </label>
          <label className="grid gap-1 text-sm font-medium">
            Ask by (Malta time)
            <Input type="datetime-local" value={v.deadline} onChange={(e) => set("deadline", e.target.value)} disabled={ownerOnly} />
          </label>
          <label className="grid gap-1 text-sm font-medium sm:col-span-2">
            Owner
            <NativeSelect value={v.owner_id} onChange={(e) => set("owner_id", e.target.value)} disabled={ownerOnly} data-clar-owner>
              <option value="">Nobody yet</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </NativeSelect>
          </label>
        </div>
        <label className="grid gap-1 text-sm font-medium">
          Answer {v.status === "answered" && "*"}
          <Textarea rows={3} maxLength={8000} value={v.answer} onChange={(e) => set("answer", e.target.value)} placeholder="The authority's reply" data-clar-answer />
        </label>
        {!ownerOnly && <VisibilityPicker value={v.visibility} onChange={(x) => set("visibility", x)} name="clar-visibility" />}
        {error && (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={save} disabled={busy} data-clar-save>
            Save
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ------------------------------------------------------------------ Checklist, sign-off and submission
export function Submission({ data, workflow, me, staff, nowMs, busy, run, name }: Props) {
  const { tender: t, rights } = data;
  const items = workflow.checklist;
  const p = checklistProgress(items);
  const s = workflow.submission;
  const signed = !!s?.signed_off_at;
  const submitted = !!s?.submitted_at;
  const closed = !["accepted", "new", "watch"].includes(t.status);
  const mayTick = rights.edit && t.status === "accepted";
  const approverOk = rights.approve && (!t.approver_id || t.approver_id === me || data.isAdmin);
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const [required, setRequired] = useState(true);
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [template, setTemplate] = useState("");
  const internalFiles = data.files.filter((f) => !f.message_id);
  const fileName = (id: string | null) => data.files.find((f) => f.id === id)?.file_name;

  return (
    <Section
      id="submission"
      title={items.length ? `Submission checklist (${p.requiredDone}/${p.required} required)` : "Submission checklist"}
      action={
        mayTick && (
          <Button variant="outline" size="sm" onClick={() => setAdding((x) => !x)} data-check-add>
            <Plus aria-hidden /> Item
          </Button>
        )
      }
    >
      {items.length === 0 && (
        <div className="grid gap-2 text-sm">
          <p className="text-muted-foreground">{t.status === "new" || t.status === "watch" ? "Accepting the tender adds the checklist for its category." : "No checklist yet."}</p>
          {mayTick && staff && (
            <div className="flex flex-wrap gap-2">
              <NativeSelect value={template} onChange={(e) => setTemplate(e.target.value)} aria-label="Checklist template" className="sm:w-64">
                <option value="">The one for its category</option>
                {workflow.templates.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </NativeSelect>
              <Button variant="outline" onClick={() => run("apply", () => applyChecklist(t.id, template || null))} disabled={busy === "apply"} data-check-apply>
                <ClipboardCheck aria-hidden /> Add checklist
              </Button>
            </div>
          )}
        </div>
      )}
      <ul className="grid gap-1">
        {items.map((i) => (
          <li key={i.id} className="flex items-start gap-2" data-check-item={i.required ? "required" : "optional"}>
            <label className="flex size-11 shrink-0 cursor-pointer items-center justify-center">
              <input
                type="checkbox"
                className="size-6"
                checked={!!i.done_at}
                disabled={!mayTick || busy === i.id || (signed && i.required)}
                onChange={(e) => run(i.id, () => tickChecklist(t.id, i.id, e.target.checked))}
                aria-label={`${i.done_at ? "Not done" : "Done"}: ${i.title}`}
              />
            </label>
            <div className="grid min-w-0 flex-1 gap-0.5 py-2 text-sm">
              <span className={cn("break-words", i.done_at && "text-muted-foreground line-through")}>
                {i.title}
                {i.required ? "" : <span className="text-xs text-muted-foreground"> · optional</span>}
              </span>
              <span className="text-xs text-muted-foreground">
                {i.kind === "document" ? "Document" : "Step"}
                {i.hint ? ` · ${i.hint}` : ""}
                {i.done_at ? ` · ${name(i.done_by)}, ${when(i.done_at)}` : ""}
                {i.file_id && fileName(i.file_id) ? ` · ${fileName(i.file_id)}` : ""}
              </span>
              {mayTick && i.kind === "document" && !i.done_at && internalFiles.length > 0 && (
                <NativeSelect
                  className="mt-1 sm:w-72"
                  value=""
                  aria-label={`Tick with a file: ${i.title}`}
                  onChange={(e) => e.target.value && run(i.id, () => tickChecklist(t.id, i.id, true, e.target.value))}
                >
                  <option value="">Tick with a file…</option>
                  {internalFiles.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.file_name}
                    </option>
                  ))}
                </NativeSelect>
              )}
            </div>
            {mayTick && !i.done_at && (
              <Button variant="ghost" size="sm" aria-label={`Remove ${i.title}`} onClick={() => run(i.id, () => deleteChecklistItem(t.id, i.id))}>
                <Trash2 aria-hidden />
              </Button>
            )}
          </li>
        ))}
      </ul>
      {adding && (
        <form
          className="grid gap-2 rounded-lg border p-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await run("check", () => addChecklistItem({ tender_id: t.id, title, kind: "document", required }))) {
              setTitle("");
              setAdding(false);
            }
          }}
        >
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Method statement" aria-label="Checklist item" maxLength={200} />
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input type="checkbox" className="size-5" checked={required} onChange={(e) => setRequired(e.target.checked)} /> Required before sign-off
          </label>
          <Button type="submit" disabled={busy === "check" || !title.trim()} className="justify-self-start">
            Add item
          </Button>
        </form>
      )}

      {/* Sign-off by the approver, then the submission receipt */}
      {(t.status === "accepted" || submitted) && (
        <div className="grid gap-2 rounded-lg border bg-muted/30 p-3 text-sm" data-signoff={signed ? "on" : "off"}>
          <p className="font-medium">Sign-off</p>
          {signed ? (
            <p>
              <Check className="mr-1 inline size-4 text-green-700" aria-hidden />
              Signed off by {name(s!.signed_off_by)}, {when(s!.signed_off_at)}
              {s!.sign_off_note ? ` — ${s!.sign_off_note}` : ""}
            </p>
          ) : (
            <p className="text-muted-foreground">
              {t.approver_id ? `${name(t.approver_id)} signs off the bid` : "Someone allowed to approve tenders signs off the bid"} once every required item is ticked.
            </p>
          )}
          {!submitted && approverOk && staff && (
            <div className="flex flex-wrap gap-2">
              {!signed && <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional)" aria-label="Sign-off note" maxLength={1000} className="sm:w-64" />}
              <Button
                variant={signed ? "ghost" : "default"}
                disabled={busy === "sign" || (!signed && !p.ready)}
                onClick={() => run("sign", () => signOff(t.id, note, !signed))}
                data-signoff-btn
                title={!signed && !p.ready ? "Tick the required items first" : undefined}
              >
                {signed ? <Undo2 aria-hidden /> : <Check aria-hidden />} {signed ? "Undo sign-off" : "Sign off the bid"}
              </Button>
            </div>
          )}
          <p className="pt-2 font-medium">Submission</p>
          {submitted ? (
            <p data-submitted>
              Submitted {when(s!.submitted_at)} by {name(s!.submitted_by)} · receipt <span className="break-all font-medium">{s!.receipt_reference}</span>
              {submittedLate(s!.submitted_at, t.submission_deadline) && <span className="font-medium text-red-700 dark:text-red-300"> · after the deadline</span>}
              {s!.receipt_file_id && fileName(s!.receipt_file_id) ? ` · ${fileName(s!.receipt_file_id)}` : ""}
              {s!.note ? ` — ${s!.note}` : ""}
            </p>
          ) : (
            <>
              <p className="text-muted-foreground">Submit on e-PPS, then record its receipt here.</p>
              {rights.submit && staff && !closed && (
                <Button onClick={() => setSubmitting(true)} disabled={!signed} className="justify-self-start" data-submit-open title={!signed ? "The bid needs its sign-off first" : undefined}>
                  <Send aria-hidden /> Record the submission
                </Button>
              )}
            </>
          )}
        </div>
      )}
      {submitting && <SubmitDialog tenderId={t.id} files={internalFiles} nowMs={nowMs} run={run} onClose={() => setSubmitting(false)} />}
    </Section>
  );
}

function SubmitDialog({ tenderId, files, nowMs, run, onClose }: { tenderId: string; files: TenderPage["files"]; nowMs: number; run: Run; onClose: () => void }) {
  const [v, setV] = useState({ reference: "", at: isoToMaltaLocal(new Date(nowMs).toISOString()), note: "", file_id: "" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    let failed: string | null = null;
    const ok = await run("submit", async () => {
      const res = await submitTender({ tender_id: tenderId, ...v });
      if (!res.ok) failed = res.error;
      return res.ok ? res : { ok: true };
    });
    setBusy(false);
    if (failed) return setError(failed);
    if (ok) onClose();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Record the submission" description="From the e-PPS submission receipt. This closes the checklist and marks the tender Submitted.">
        <label className="grid gap-1 text-sm font-medium">
          Receipt reference *
          <Input value={v.reference} maxLength={120} onChange={(e) => setV({ ...v, reference: e.target.value })} placeholder="e.g. EPPS-RCPT-123456" data-submit-ref />
        </label>
        <label className="grid gap-1 text-sm font-medium">
          Submitted at (Malta time) *
          <Input type="datetime-local" value={v.at} onChange={(e) => setV({ ...v, at: e.target.value })} data-submit-at />
        </label>
        {files.length > 0 && (
          <label className="grid gap-1 text-sm font-medium">
            Receipt file
            <NativeSelect value={v.file_id} onChange={(e) => setV({ ...v, file_id: e.target.value })}>
              <option value="">None — upload it under Files first</option>
              {files.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.file_name}
                </option>
              ))}
            </NativeSelect>
          </label>
        )}
        <label className="grid gap-1 text-sm font-medium">
          Note
          <Textarea rows={2} maxLength={1000} value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} />
        </label>
        {error && (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={save} disabled={busy} data-submit-save>
            Record submission
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ------------------------------------------------------------------ Outcome
export function OutcomeDialog2({ id, outcome, existing, onClose, onDone }: { id: string; outcome: Outcome; existing: Workflow["outcome"]; onClose: () => void; onDone: () => void }) {
  const same = existing?.outcome === outcome ? existing : null;
  const [v, setV] = useState({
    reason: same?.reason ?? "",
    note: same?.note ?? "",
    competitor: same?.competitor ?? "",
    winning_price: same?.winning_price != null ? String(same.winning_price) : "",
    lessons: same?.lessons ?? "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const title = outcome === "won" ? "We won it" : outcome === "lost" ? "We lost it" : "No bid";
  const submit = async () => {
    if (!v.reason) return setError("Choose why");
    setBusy(true);
    const res = await recordOutcome({ tender_id: id, outcome, ...v });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    toast.success(res.message ?? "Saved");
    onClose();
    onDone();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={title}
        description={outcome === "no_bid" ? "We're not submitting. Its CRM opportunity is closed as lost." : "Its CRM opportunity moves to the same result. Competitor and price only if known."}
      >
        <label className="grid gap-1 text-sm font-medium">
          Why *
          <NativeSelect value={v.reason} onChange={(e) => setV({ ...v, reason: e.target.value })} data-outcome-reason>
            <option value="">Choose…</option>
            {OUTCOME_REASONS[outcome].map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </NativeSelect>
        </label>
        {outcome !== "no_bid" && (
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="grid gap-1 text-sm font-medium">
              {outcome === "won" ? "Runner-up (if known)" : "Who won (if known)"}
              <Input value={v.competitor} maxLength={200} onChange={(e) => setV({ ...v, competitor: e.target.value })} data-outcome-competitor />
            </label>
            <label className="grid gap-1 text-sm font-medium">
              Winning price, EUR excl. VAT
              <Input inputMode="decimal" value={v.winning_price} onChange={(e) => setV({ ...v, winning_price: e.target.value })} data-outcome-price />
            </label>
          </div>
        )}
        <label className="grid gap-1 text-sm font-medium">
          Note
          <Textarea rows={2} maxLength={1000} value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} />
        </label>
        <label className="grid gap-1 text-sm font-medium">
          Lessons learned
          <Textarea rows={3} maxLength={4000} value={v.lessons} onChange={(e) => setV({ ...v, lessons: e.target.value })} placeholder="What to do the same, or differently, next time" data-outcome-lessons />
        </label>
        {error && (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={busy} data-outcome-confirm>
            Save
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** The recorded result, and for a won tender: link it to a client, site, project, ticket and maintenance plan. */
export function OutcomeCard({ data, workflow, staff, run, name, onEdit }: Props & { onEdit: (o: Outcome) => void }) {
  const { rights } = data;
  const o = workflow.outcome;
  const [converting, setConverting] = useState(false);
  if (!o) return null;
  return (
    <Section id="outcome" title="Outcome">
      <dl className="grid gap-2 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          {o.outcome === "won" ? <Trophy className="size-4 text-green-700" aria-hidden /> : <X className="size-4 text-muted-foreground" aria-hidden />}
          <span className="font-medium" data-outcome={o.outcome}>
            {o.outcome === "won" ? "Won" : o.outcome === "lost" ? "Lost" : "No bid"}
          </span>
          <span>· {OUTCOME_REASON_LABEL[o.outcome]?.[o.reason] ?? o.reason}</span>
        </div>
        {o.competitor && <p>{o.outcome === "won" ? "Runner-up" : "Won by"}: {o.competitor}</p>}
        {o.winning_price != null && <p>Winning price: {euro(o.winning_price)} excl. VAT</p>}
        {o.note && <p className="whitespace-pre-wrap break-words">{o.note}</p>}
        {o.lessons && (
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Lessons learned</dt>
            <dd className="whitespace-pre-wrap break-words">{o.lessons}</dd>
          </div>
        )}
        <p className="text-xs text-muted-foreground">
          {name(o.recorded_by)} · {when(o.recorded_at)}
        </p>
      </dl>
      {rights.outcome && staff && (
        <Button variant="outline" size="sm" className="justify-self-start" onClick={() => onEdit(o.outcome)} data-outcome-edit>
          <Pencil aria-hidden /> Change the details
        </Button>
      )}
      {o.outcome === "won" && (
        <div className="grid gap-2 rounded-lg border bg-muted/30 p-3 text-sm" data-convert>
          <p className="font-medium">Make it real work</p>
          <ul className="grid gap-1">
            <li>Client: {data.customer ? <Link className="text-primary underline-offset-2 hover:underline" href={`/clients/${data.customer.id}`}>{data.customer.name}</Link> : "not yet"}</li>
            <li>Project: {data.project ? <Link className="text-primary underline-offset-2 hover:underline" href={`/projects/${data.project.id}`}>{data.project.name}</Link> : "not yet"}</li>
            <li>
              Maintenance:{" "}
              {workflow.maintPlan ? (
                <Link className="text-primary underline-offset-2 hover:underline" href={`/aftersales/maintenance/${workflow.maintPlan.id}`}>
                  {workflow.maintPlan.name}
                </Link>
              ) : workflow.maintPlanId ? (
                "linked"
              ) : (
                "none"
              )}
            </li>
          </ul>
          {rights.outcome && staff && (
            <Button variant="outline" className="justify-self-start" onClick={() => setConverting(true)} data-convert-open>
              <Plus aria-hidden /> Client, site, project or maintenance
            </Button>
          )}
        </div>
      )}
      {converting && <ConvertDialog data={data} workflow={workflow} run={run} onClose={() => setConverting(false)} />}
    </Section>
  );
}

function Toggle({ on, set, label, disabled }: { on: boolean; set: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <label className="flex min-h-11 items-center gap-2 text-sm font-medium">
      <input type="checkbox" className="size-5" checked={on} disabled={disabled} onChange={(e) => set(e.target.checked)} /> {label}
    </label>
  );
}

function ConvertDialog({ data, workflow, run, onClose }: { data: TenderPage; workflow: Workflow; run: Run; onClose: () => void }) {
  const t = data.tender;
  const [site, setSite] = useState({ on: false, name: "", address: "" });
  const [project, setProject] = useState({ on: !data.project, name: t.title.slice(0, 200), code: "", start_date: "" });
  const [ticket, setTicket] = useState({ on: false, subject: "" });
  const [maint, setMaint] = useState({ on: false, title: "", every_unit: "months", every_count: "6", next_due: "" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    let failed: string | null = null;
    const ok = await run("convert", async () => {
      const res = await convertTender({
        tender_id: t.id,
        site: site.on ? { name: site.name, address: site.address } : null,
        project: project.on ? { name: project.name, code: project.code, start_date: project.start_date } : null,
        ticket: ticket.on ? { subject: ticket.subject } : null,
        maintenance: maint.on ? { title: maint.title, every_unit: maint.every_unit, every_count: maint.every_count, next_due: maint.next_due } : null,
      });
      if (!res.ok) failed = res.error;
      return res.ok ? res : { ok: true };
    });
    setBusy(false);
    if (failed) return setError(failed);
    if (ok) onClose();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Won — make it real work" description="Uses the tender's opportunity: the client is made from it if it's still a prospect. Everything links back to the tender.">
        <Toggle on={site.on} set={(on) => setSite({ ...site, on })} label="A new site" />
        {site.on && (
          <div className="grid gap-2 sm:grid-cols-2">
            <Input value={site.name} onChange={(e) => setSite({ ...site, name: e.target.value })} placeholder="Site name" aria-label="Site name" maxLength={160} />
            <Input value={site.address} onChange={(e) => setSite({ ...site, address: e.target.value })} placeholder="Address" aria-label="Site address" maxLength={300} />
          </div>
        )}
        <Toggle on={project.on} set={(on) => setProject({ ...project, on })} label={data.project ? "A project (it already has one)" : "A project"} disabled={!!data.project} />
        {project.on && (
          <div className="grid gap-2 sm:grid-cols-3">
            <Input className="sm:col-span-3" value={project.name} onChange={(e) => setProject({ ...project, name: e.target.value })} aria-label="Project name" maxLength={200} />
            <Input value={project.code} onChange={(e) => setProject({ ...project, code: e.target.value })} placeholder="Code" aria-label="Project code" maxLength={40} />
            <Input type="date" value={project.start_date} onChange={(e) => setProject({ ...project, start_date: e.target.value })} aria-label="Start date" />
          </div>
        )}
        <Toggle on={ticket.on} set={(on) => setTicket({ ...ticket, on })} label="An aftersales ticket" />
        {ticket.on && <Input value={ticket.subject} onChange={(e) => setTicket({ ...ticket, subject: e.target.value })} placeholder="Ticket subject" aria-label="Ticket subject" maxLength={200} />}
        <Toggle on={maint.on} set={(on) => setMaint({ ...maint, on })} label={workflow.maintPlanId ? "A maintenance plan (it already has one)" : "A maintenance plan"} disabled={!!workflow.maintPlanId} />
        {maint.on && (
          <div className="grid gap-2 sm:grid-cols-3">
            <Input className="sm:col-span-3" value={maint.title} onChange={(e) => setMaint({ ...maint, title: e.target.value })} placeholder={`Maintenance · ${t.title}`.slice(0, 80)} aria-label="Plan title" maxLength={200} />
            <Input inputMode="numeric" value={maint.every_count} onChange={(e) => setMaint({ ...maint, every_count: e.target.value })} aria-label="Every (number)" />
            <NativeSelect value={maint.every_unit} onChange={(e) => setMaint({ ...maint, every_unit: e.target.value })} aria-label="Every (unit)">
              <option value="weeks">weeks</option>
              <option value="months">months</option>
              <option value="years">years</option>
            </NativeSelect>
            <Input type="date" value={maint.next_due} onChange={(e) => setMaint({ ...maint, next_due: e.target.value })} aria-label="First visit" />
          </div>
        )}
        {error && (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={save} disabled={busy || (!site.on && !project.on && !ticket.on && !maint.on)} data-convert-save>
            Make them
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Download this tender as a PDF, or the list as CSV / PDF: only the fields this person may see; recorded. */
export function ExportLink({ href, label, icon = "download" }: { href: string; label: string; icon?: "download" | "file" }) {
  return (
    <Button variant="outline" asChild>
      <a href={href} data-tender-export={href.includes("format=pdf") ? "pdf" : "csv"}>
        {icon === "file" ? <FileText aria-hidden /> : <Download aria-hidden />} {label}
      </a>
    </Button>
  );
}

