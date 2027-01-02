"use client";

import { Download, FileText, Globe, Loader2, Lock, Plus, Trash2, Upload, UserPlus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { toast } from "sonner";
import {
  addNote,
  addTenderPerson,
  deleteContact,
  deleteFile,
  deleteNote,
  fileUploadTicket,
  registerFile,
  removeTenderPerson,
  saveContact,
  saveRouting,
  saveTask,
  saveTenderPricing,
  toggleTask,
} from "@/app/(app)/tenders/actions";
import { shareFile } from "@/app/(app)/tenders/workflow-actions";
import { Clarifications, Messages, OutcomeCard, OutcomeDialog2, Submission } from "@/components/tenders/tender-workflow";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import type { TenderPage } from "@/lib/data/tenders";
import { euro, marginPct } from "@/lib/opportunities";
import { createClient } from "@/lib/supabase/client";
import { deadlineState, PEOPLE_ROLES, PERSON_ROLE_LABEL, relativeDays, TASK_KIND_LABEL, when } from "@/lib/tenders";
import { cn } from "@/lib/utils";

type Res = { ok: boolean; error?: string; message?: string };
const MAX_FILE = 52_428_800;
const size = (b: number | null) => (b == null ? "" : b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toFixed(1)} MB`);

const EVENT_TEXT: Record<string, (d: Record<string, unknown>) => string> = {
  created: (d) => `Added${d.source ? ` (${d.source === "manual" ? "by hand" : String(d.source)})` : ""}`,
  updated: (d) => `Updated from the import: ${Object.keys(d).join(", ").replace(/_/g, " ")}`,
  cancelled: () => "The authority cancelled it",
  status: (d) => `Status: ${String(d.from ?? "")} → ${String(d.to ?? "")}`,
  accepted: (d) => `Accepted — ${String(d.opportunity ?? "opportunity")} and six tasks made`,
  rejected: (d) => `Rejected${d.reason ? ` (${String(d.reason).replace(/_/g, " ")})` : ""}`,
  watched: (d) => (d.on ? "Started watching" : "Stopped watching"),
  person_added: (d) => `${String(d.person ?? "Someone")} added`,
  person_removed: (d) => `${String(d.person ?? "Someone")} removed`,
  file_added: (d) => `File added: ${String(d.file ?? "")}`,
  file_downloaded: (d) => `File downloaded: ${String(d.file ?? "")}`,
  task_done: (d) => `${d.done ? "Done" : "Reopened"}: ${String(d.task ?? "")}`,
  // 24D (0079)
  message: (d) => `${d.visibility === "shared" ? "Shared message" : "Message"}${d.files ? " with files" : ""}`,
  clarification: (d) => `Q${String(d.number ?? "")}: ${String(d.status ?? "").replace("draft", "to ask")}`,
  checklist: (d) => `${d.done ? "Ticked" : "Unticked"}: ${String(d.item ?? "")}`,
  signed_off: (d) => (d.on === false ? "Sign-off undone" : "Bid signed off"),
  submitted: (d) => `Submitted — receipt ${String(d.reference ?? "")}${d.late ? " (after the deadline)" : ""}`,
  outcome: (d) => `Outcome: ${d.outcome === "no_bid" ? "No bid" : d.outcome === "won" ? "Won" : "Lost"}`,
  converted: (d) => `Linked: ${Object.keys((d.made as Record<string, unknown>) ?? d).join(", ").replace(/_id/g, "").replace(/_/g, " ")}`,
  exported: (d) => `Exported (${String(d.format ?? "").toUpperCase()})`,
  file_shared: (d) => `${String(d.file ?? "File")} ${d.visibility === "shared" ? "shared with partners" : "made internal"}`,
};

function Section({ title, children, action, id }: { title: string; children: React.ReactNode; action?: React.ReactNode; id: string }) {
  return (
    <section className="grid content-start gap-3 rounded-xl border bg-card p-4" aria-labelledby={`${id}-h`} data-tender-section={id}>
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

/** The tender's working parts. Each list is what the database returned for this person. */
export function TenderSections({ data, me, staff, nowMs }: { data: TenderPage; me: string; staff: boolean; nowMs: number }) {
  const router = useRouter();
  const { rights } = data;
  const [busy, setBusy] = useState<string | null>(null);
  const run = async (key: string, fn: () => Promise<Res>) => {
    setBusy(key);
    const res = await fn();
    setBusy(null);
    if (!res.ok) {
      toast.error(res.error ?? "Couldn't save");
      return false;
    }
    if (res.message) toast.success(res.message);
    router.refresh();
    return true;
  };
  const name = (id: string | null) => (id ? (data.names[id] ?? "Orion") : "—");
  const wf = data.workflow;
  const [outcomeEdit, setOutcomeEdit] = useState<"won" | "lost" | "no_bid" | null>(null);
  const internal = rights.internal !== false;
  const wp = wf ? { data, workflow: wf, me, staff, nowMs, busy, run, name } : null;

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      {wp && wp.workflow.outcome && <OutcomeCard {...wp} onEdit={setOutcomeEdit} />}
      {wp && internal && <Submission {...wp} />}
      <Tasks data={data} me={me} nowMs={nowMs} busy={busy} run={run} name={name} />
      <People data={data} busy={busy} run={run} staff={staff} />
      {data.rights.pricing_view && <PricingCard data={data} run={run} busy={busy} />}
      <Contacts data={data} busy={busy} run={run} />
      {wp && <Clarifications {...wp} />}
      <Files data={data} run={run} />
      {wp ? <Messages {...wp} /> : <Notes data={data} me={me} busy={busy} run={run} name={name} />}
      <Section id="history" title="History">
        {data.events.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing yet.</p>
        ) : (
          <ol className="grid gap-2 text-sm">
            {data.events.map((e) => (
              <li key={e.id} className="grid gap-0.5 border-l-2 pl-3">
                <span>{(EVENT_TEXT[e.kind] ?? (() => e.kind))(e.detail ?? {})}</span>
                <span className="text-xs text-muted-foreground">
                  {when(e.created_at)}
                  {e.actor_id ? ` · ${name(e.actor_id)}` : ""}
                </span>
              </li>
            ))}
          </ol>
        )}
      </Section>
      {!rights.edit && !staff && (
        <p className="text-sm text-muted-foreground lg:col-span-2">
          {wf ? "You can read this tender, tick your tasks, follow it and send messages." : "You can read this tender, tick your tasks, follow it and add notes."} Ask Orion to change anything else.
        </p>
      )}
      {outcomeEdit && wf && <OutcomeDialog2 id={data.tender.id} outcome={outcomeEdit} existing={wf.outcome} onClose={() => setOutcomeEdit(null)} onDone={() => router.refresh()} />}
    </div>
  );
}

type Part = { data: TenderPage; busy: string | null; run: (key: string, fn: () => Promise<Res>) => Promise<boolean> };

function Tasks({ data, me, nowMs, busy, run, name }: Part & { me: string; nowMs: number; name: (id: string | null) => string }) {
  const { tender: t, rights } = data;
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const [due, setDue] = useState("");
  const [who, setWho] = useState("");
  const onTender = data.people.map((p) => ({ id: p.user_id, name: p.name }));
  const uniq = [...new Map(onTender.map((p) => [p.id, p])).values()];
  const open = data.tasks.filter((k) => !k.done_at).length;
  return (
    <Section
      id="tasks"
      title={data.tasks.length ? `Tasks (${open} open)` : "Tasks"}
      action={
        rights.edit && (
          <Button variant="outline" size="sm" onClick={() => setAdding((x) => !x)} data-task-add>
            <Plus aria-hidden /> Task
          </Button>
        )
      }
    >
      {data.tasks.length === 0 && !adding && (
        <p className="text-sm text-muted-foreground">{t.status === "new" || t.status === "watch" ? "Accept the tender to get the six bid tasks." : "No tasks."}</p>
      )}
      <ul className="grid gap-1">
        {data.tasks.map((k) => {
          const ds = deadlineState(k.due_at, nowMs);
          const mayTick = k.assignee_id === me || rights.edit;
          const blocked = (k.kind === "approval" && !rights.approve) || (k.kind === "submission" && !rights.submit);
          return (
            <li key={k.id} className="flex items-start gap-2 rounded-lg" data-tender-task={k.kind}>
              {/* The box sits in a 44px tap area. */}
              <label className="flex size-11 shrink-0 cursor-pointer items-center justify-center">
              <input
                type="checkbox"
                className="size-6"
                checked={!!k.done_at}
                disabled={!mayTick || blocked || busy === k.id}
                onChange={(e) => run(k.id, () => toggleTask(t.id, k.id, e.target.checked))}
                aria-label={`${k.done_at ? "Reopen" : "Done"}: ${k.title}`}
                title={blocked ? (k.kind === "approval" ? "Needs someone allowed to approve tenders" : "Needs someone allowed to submit tenders") : undefined}
              />
              </label>
              <div className="grid min-w-0 flex-1 gap-0.5 py-2">
                <span className={cn("break-words", k.done_at && "text-muted-foreground line-through")}>{k.title}</span>
                <span className="text-xs text-muted-foreground">
                  {k.kind !== "other" ? `${TASK_KIND_LABEL[k.kind]} · ` : ""}
                  {k.due_at ? (
                    <span className={cn(!k.done_at && (ds === "past" || ds === "today") && "font-medium text-red-700 dark:text-red-300")}>
                      due {when(k.due_at)} ({relativeDays(k.due_at, nowMs)})
                    </span>
                  ) : (
                    "no date"
                  )}
                  {` · ${k.assignee_id ? name(k.assignee_id) : "nobody yet"}`}
                </span>
              </div>
            </li>
          );
        })}
      </ul>
      {adding && (
        <form
          className="grid gap-2 rounded-lg border p-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!title.trim()) return void toast.error("Write the task");
            if (await run("task", () => saveTask({ tender_id: t.id, title, due_at: due, assignee_id: who }))) {
              setTitle("");
              setDue("");
              setWho("");
              setAdding(false);
            }
          }}
        >
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Ask the supplier for a datasheet" aria-label="Task" maxLength={200} />
          <div className="grid gap-2 sm:grid-cols-2">
            <Input type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} aria-label="Due (Malta time)" />
            <NativeSelect value={who} onChange={(e) => setWho(e.target.value)} aria-label="For">
              <option value="">Nobody yet</option>
              {uniq.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </NativeSelect>
          </div>
          <Button type="submit" disabled={busy === "task"} className="justify-self-start">
            Add task
          </Button>
        </form>
      )}
    </Section>
  );
}

function People({ data, busy, run, staff }: Part & { staff: boolean }) {
  const { tender: t, rights } = data;
  const [adding, setAdding] = useState(false);
  const [who, setWho] = useState("");
  const [role, setRole] = useState("member");
  const [routing, setRouting] = useState(false);
  const [r, setR] = useState({ owner_id: t.owner_id ?? "", backup_id: t.backup_id ?? "", approver_id: t.approver_id ?? "", team_id: t.team_id ?? "" });
  const assigned = data.people.filter((p) => !["owner", "backup", "approver"].includes(p.role));
  const routed = data.people.filter((p) => ["owner", "backup", "approver"].includes(p.role));
  const kindText = (k: string) => (k === "tender_only" ? " (tender-only)" : k === "external" ? " (external)" : "");
  return (
    <Section
      id="people"
      title="People"
      action={
        rights.assign && (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => setAdding((x) => !x)} data-person-add>
              <UserPlus aria-hidden /> Add person
            </Button>
            {staff && (
              <Button variant="ghost" size="sm" onClick={() => setRouting((x) => !x)} data-routing-edit>
                Routing
              </Button>
            )}
          </div>
        )
      }
    >
      <ul className="grid gap-1 text-sm">
        {routed.map((p) => (
          <li key={`${p.role}-${p.user_id}`} className="flex min-h-11 items-center justify-between gap-2">
            <span>
              {p.name}
              {kindText(p.kind)}
            </span>
            <span className="text-muted-foreground">{PERSON_ROLE_LABEL[p.role] ?? p.role}</span>
          </li>
        ))}
        {assigned.map((p) => (
          <li key={p.user_id} className="flex min-h-11 items-center justify-between gap-2" data-tender-person={p.user_id}>
            <span>
              {p.name}
              {kindText(p.kind)}
            </span>
            <span className="flex items-center gap-1 text-muted-foreground">
              {PERSON_ROLE_LABEL[p.role] ?? p.role}
              {rights.assign && (
                <Button variant="ghost" size="sm" aria-label={`Remove ${p.name}`} disabled={busy === p.user_id} onClick={() => run(p.user_id, () => removeTenderPerson(t.id, p.user_id))}>
                  <Trash2 aria-hidden />
                </Button>
              )}
            </span>
          </li>
        ))}
        {routed.length + assigned.length === 0 && <li className="text-muted-foreground">Nobody yet. {staff ? "Give the category an owner (CRM → Categories), or add people here." : ""}</li>}
      </ul>
      {adding && (
        <form
          className="grid gap-2 rounded-lg border p-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!who) return void toast.error("Choose who");
            if (await run("person", () => addTenderPerson({ tender_id: t.id, user_id: who, role }))) {
              setWho("");
              setAdding(false);
            }
          }}
        >
          {data.assignable.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nobody else can be added: only people whose access already covers this tender (Admin → Access rights) can be put on it.</p>
          ) : (
            <>
              <div className="grid gap-2 sm:grid-cols-2">
                <NativeSelect value={who} onChange={(e) => setWho(e.target.value)} aria-label="Person" data-person-pick>
                  <option value="">Choose…</option>
                  {data.assignable.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                      {kindText(p.kind)}
                    </option>
                  ))}
                </NativeSelect>
                <NativeSelect value={role} onChange={(e) => setRole(e.target.value)} aria-label="Role">
                  {PEOPLE_ROLES.map((x) => (
                    <option key={x.value} value={x.value}>
                      {x.label}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <p className="text-xs text-muted-foreground">Only people whose access already covers this tender are listed. They&apos;re told.</p>
              <Button type="submit" disabled={busy === "person"} className="justify-self-start" data-person-save>
                Add
              </Button>
            </>
          )}
        </form>
      )}
      {routing && staff && (
        <form
          className="grid gap-2 rounded-lg border p-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await run("routing", () => saveRouting({ id: t.id, ...r }))) setRouting(false);
          }}
        >
          {(["owner_id", "backup_id", "approver_id"] as const).map((k) => (
            <label key={k} className="grid gap-1 text-sm font-medium">
              {k === "owner_id" ? "Owner" : k === "backup_id" ? "Backup" : "Approver"}
              <NativeSelect value={r[k]} onChange={(e) => setR((x) => ({ ...x, [k]: e.target.value }))}>
                <option value="">Nobody</option>
                {data.staffPeople.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </NativeSelect>
            </label>
          ))}
          <label className="grid gap-1 text-sm font-medium">
            Team
            <NativeSelect value={r.team_id} onChange={(e) => setR((x) => ({ ...x, team_id: e.target.value }))}>
              <option value="">No team</option>
              {data.teams.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </NativeSelect>
          </label>
          <p className="text-xs text-muted-foreground">They see it only if their access covers it.</p>
          <Button type="submit" disabled={busy === "routing"} className="justify-self-start">
            Save routing
          </Button>
        </form>
      )}
    </Section>
  );
}

function PricingCard({ data, run, busy }: Part) {
  const { tender: t, rights, pricing } = data;
  const [editing, setEditing] = useState(false);
  const [f, setF] = useState({ bid_price: pricing?.bid_price != null ? String(pricing.bid_price) : "", cost: pricing?.cost != null ? String(pricing.cost) : "", note: pricing?.note ?? "" });
  const pct = marginPct(pricing?.bid_price ?? null, pricing?.cost ?? null);
  return (
    <Section
      id="pricing"
      title="Our bid (pricing)"
      action={
        rights.pricing_edit && !editing && (
          <Button variant="outline" size="sm" onClick={() => setEditing(true)} data-pricing-edit>
            {pricing ? "Change" : "Add pricing"}
          </Button>
        )
      }
    >
      <p className="text-xs text-muted-foreground">Euro, excluding VAT. Only people with a pricing grant see this.</p>
      {!editing && (
        <dl className="grid grid-cols-3 gap-2 text-sm" data-tender-pricing>
          <div>
            <dt className="text-xs text-muted-foreground">Bid price</dt>
            <dd className="font-semibold">{euro(pricing?.bid_price)}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Cost</dt>
            <dd>{euro(pricing?.cost)}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Margin</dt>
            <dd>
              {euro(pricing?.margin)}
              {pct != null ? ` (${pct}%)` : ""}
            </dd>
          </div>
          {pricing?.note && <p className="col-span-3 break-words">{pricing.note}</p>}
        </dl>
      )}
      {editing && (
        <form
          className="grid gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await run("pricing", () => saveTenderPricing({ tender_id: t.id, ...f }))) setEditing(false);
          }}
        >
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="grid gap-1 text-sm font-medium">
              Bid price (€)
              <Input inputMode="decimal" value={f.bid_price} onChange={(e) => setF((x) => ({ ...x, bid_price: e.target.value }))} data-pricing-bid />
            </label>
            <label className="grid gap-1 text-sm font-medium">
              Cost (€)
              <Input inputMode="decimal" value={f.cost} onChange={(e) => setF((x) => ({ ...x, cost: e.target.value }))} />
            </label>
          </div>
          <Textarea rows={2} maxLength={1000} value={f.note} onChange={(e) => setF((x) => ({ ...x, note: e.target.value }))} placeholder="Note" aria-label="Pricing note" />
          <div className="flex gap-2">
            <Button type="submit" disabled={busy === "pricing"} data-pricing-save>
              Save pricing
            </Button>
            <Button type="button" variant="outline" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </div>
        </form>
      )}
    </Section>
  );
}

function Contacts({ data, busy, run }: Part) {
  const { tender: t, rights } = data;
  const [adding, setAdding] = useState(false);
  const [f, setF] = useState({ name: "", organisation: "", role: "", email: "", phone: "" });
  return (
    <Section
      id="contacts"
      title="Tender contacts"
      action={
        rights.edit && (
          <Button variant="outline" size="sm" onClick={() => setAdding((x) => !x)} data-contact-add>
            <Plus aria-hidden /> Contact
          </Button>
        )
      }
    >
      <p className="text-xs text-muted-foreground">Only people on this tender see these. Orion never contacts anyone for you.</p>
      {data.contacts.length === 0 && !adding && <p className="text-sm text-muted-foreground">None yet.</p>}
      <ul className="grid gap-2 text-sm">
        {data.contacts.map((c) => (
          <li key={c.id} className="flex items-start justify-between gap-2" data-tender-contact>
            <div className="grid min-w-0 gap-0.5">
              <span className="font-medium">{c.name}</span>
              <span className="break-words text-muted-foreground">{[c.role, c.organisation].filter(Boolean).join(" · ")}</span>
              {c.email && (
                <a className="min-h-11 break-all text-primary underline-offset-2 hover:underline" href={`mailto:${c.email}`}>
                  {c.email}
                </a>
              )}
              {c.phone && (
                <a className="min-h-11 text-primary underline-offset-2 hover:underline" href={`tel:${c.phone.replace(/\s/g, "")}`}>
                  {c.phone}
                </a>
              )}
            </div>
            {rights.edit && (
              <Button variant="ghost" size="sm" aria-label={`Remove ${c.name}`} disabled={busy === c.id} onClick={() => run(c.id, () => deleteContact(t.id, c.id))}>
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
            if (await run("contact", () => saveContact({ tender_id: t.id, ...f }))) {
              setF({ name: "", organisation: "", role: "", email: "", phone: "" });
              setAdding(false);
            }
          }}
        >
          <Input value={f.name} onChange={(e) => setF((x) => ({ ...x, name: e.target.value }))} placeholder="Name" aria-label="Name" maxLength={160} />
          <div className="grid gap-2 sm:grid-cols-2">
            <Input value={f.organisation} onChange={(e) => setF((x) => ({ ...x, organisation: e.target.value }))} placeholder="Organisation" aria-label="Organisation" maxLength={160} />
            <Input value={f.role} onChange={(e) => setF((x) => ({ ...x, role: e.target.value }))} placeholder="Role" aria-label="Role" maxLength={120} />
            <Input type="email" inputMode="email" value={f.email} onChange={(e) => setF((x) => ({ ...x, email: e.target.value }))} placeholder="Email" aria-label="Email" maxLength={254} />
            <Input type="tel" inputMode="tel" value={f.phone} onChange={(e) => setF((x) => ({ ...x, phone: e.target.value }))} placeholder="Phone" aria-label="Phone" maxLength={40} />
          </div>
          <Button type="submit" disabled={busy === "contact"} className="justify-self-start">
            Add contact
          </Button>
        </form>
      )}
    </Section>
  );
}

function Files({ data, run }: Omit<Part, "busy">) {
  const { tender: t, rights } = data;
  const wf = !!data.workflow;
  const internal = rights.internal !== false;
  // Message attachments are listed with their message.
  const files = data.files.filter((f) => !f.message_id);
  const input = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    setUploading(true);
    for (const file of Array.from(files)) {
      if (file.size > MAX_FILE) {
        toast.error(`${file.name}: files up to 50 MB`);
        continue;
      }
      const ticket = await fileUploadTicket(t.id, file.name);
      if (!ticket.ok || !ticket.data) {
        toast.error(ticket.ok ? "Couldn't start the upload" : ticket.error);
        continue;
      }
      const { error } = await createClient().storage.from("tenders").uploadToSignedUrl(ticket.data.path, ticket.data.token, file, { contentType: file.type || "application/octet-stream" });
      if (error) {
        toast.error(`${file.name}: ${error.message}`);
        continue;
      }
      await run("file", () => registerFile({ tender_id: t.id, storage_path: ticket.data!.path, file_name: file.name.slice(0, 255), mime_type: file.type || null, size_bytes: file.size }));
    }
    setUploading(false);
    if (input.current) input.current.value = "";
  };
  return (
    <Section
      id="files"
      title="Files"
      action={
        rights.edit && (
          <>
            <input ref={input} type="file" multiple hidden onChange={(e) => upload(e.target.files)} data-file-input />
            <Button variant="outline" size="sm" onClick={() => input.current?.click()} disabled={uploading} data-file-upload>
              {uploading ? <Loader2 className="animate-spin" aria-hidden /> : <Upload aria-hidden />} Upload
            </Button>
          </>
        )
      }
    >
      <p className="text-xs text-muted-foreground">
        Private to this tender. Every download is recorded.{wf && internal ? " New files are internal; share one to let the JV / external partners on the tender see it." : ""}
      </p>
      {files.length === 0 && <p className="text-sm text-muted-foreground">No files yet.</p>}
      <ul className="grid gap-1 text-sm">
        {files.map((f) => (
          <li key={f.id} className="flex items-center justify-between gap-2" data-tender-file={f.id}>
            <span className="flex min-w-0 items-center gap-2">
              <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              <span className="break-all">{f.file_name}</span>
              <span className="shrink-0 text-xs text-muted-foreground">{size(f.size_bytes)}</span>
              {wf && internal && f.visibility === "shared" && (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900 dark:bg-amber-950 dark:text-amber-200" data-file-visibility="shared">
                  <Globe className="size-3" aria-hidden /> Shared
                </span>
              )}
            </span>
            <span className="flex shrink-0 items-center gap-1">
              {rights.download ? (
                <Button variant="ghost" size="sm" asChild>
                  <a href={`/api/tenders/files/${f.id}`} aria-label={`Download ${f.file_name}`} data-file-download>
                    <Download aria-hidden />
                  </a>
                </Button>
              ) : (
                <span className="text-xs text-muted-foreground">No download access</span>
              )}
              {wf && internal && rights.edit && (
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={f.visibility === "shared" ? `Make ${f.file_name} internal` : `Share ${f.file_name} with partners`}
                  title={f.visibility === "shared" ? "Make internal" : "Share with partners"}
                  onClick={() => run(f.id, () => shareFile(t.id, f.id, f.visibility === "shared" ? "internal" : "shared"))}
                  data-file-share={f.visibility}
                >
                  {f.visibility === "shared" ? <Lock aria-hidden /> : <Globe aria-hidden />}
                </Button>
              )}
              {rights.edit && (
                <Button variant="ghost" size="sm" aria-label={`Remove ${f.file_name}`} onClick={() => run(f.id, () => deleteFile(t.id, f.id))}>
                  <Trash2 aria-hidden />
                </Button>
              )}
            </span>
          </li>
        ))}
      </ul>
    </Section>
  );
}

function Notes({ data, me, busy, run, name }: Part & { me: string; name: (id: string | null) => string }) {
  const { tender: t } = data;
  const [body, setBody] = useState("");
  return (
    <Section id="notes" title="Notes">
      <form
        className="grid gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!body.trim()) return;
          if (await run("note", () => addNote({ tender_id: t.id, body }))) setBody("");
        }}
      >
        <Textarea rows={2} maxLength={4000} value={body} onChange={(e) => setBody(e.target.value)} placeholder="A note for the people on this tender" aria-label="Note" data-note-body />
        <Button type="submit" variant="outline" disabled={busy === "note" || !body.trim()} className="justify-self-start" data-note-save>
          Add note
        </Button>
      </form>
      <ul className="grid gap-2 text-sm">
        {data.notes.map((n) => (
          <li key={n.id} className="grid gap-0.5 rounded-lg bg-muted/50 p-2" data-tender-note>
            <span className="whitespace-pre-wrap break-words">{n.body}</span>
            <span className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
              {name(n.author_id)} · {when(n.created_at)}
              {n.author_id === me && (
                <Button variant="ghost" size="sm" aria-label="Delete note" disabled={busy === n.id} onClick={() => run(n.id, () => deleteNote(t.id, n.id))}>
                  <Trash2 aria-hidden />
                </Button>
              )}
            </span>
          </li>
        ))}
      </ul>
    </Section>
  );
}
