"use client";

import { Ban, Check, ExternalLink, Eye, EyeOff, FileText, Hand, Pencil, RefreshCw, RotateCcw, Send, ThumbsDown, Trash2, Trophy, X } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { acceptTender, deleteTender, rejectTender, saveTask, setTenderStatus, watchTender } from "@/app/(app)/tenders/actions";
import { Input } from "@/components/ui/input";
import { TenderDialog } from "@/components/tenders/tender-dialog";
import { TenderSections } from "@/components/tenders/tender-sections";
import { OutcomeDialog2 } from "@/components/tenders/tender-workflow";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useConfirm } from "@/components/ui/confirm";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { NativeSelect } from "@/components/ui/native-select";
import { StatusBadge } from "@/components/ui/status-badge";
import { Textarea } from "@/components/ui/textarea";
import type { TenderPage } from "@/lib/data/tenders";
import { euro, LOST_REASONS, WON_REASONS } from "@/lib/opportunities";
import { TONE } from "@/lib/status";
import {
  acceptPlan,
  deadlineState,
  defaultRevisit,
  FIELD_LABEL,
  isUndecided,
  REJECT_LABEL,
  REJECT_REASONS,
  relativeDays,
  SOURCE_LABEL,
  TENDER_STATUS_LABEL,
  TENDER_STATUS_TONE,
  when,
} from "@/lib/tenders";
import { cn } from "@/lib/utils";

const date = (d: string | null) => (d ? new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" }).format(new Date(`${d}T12:00:00Z`)) : "—");

function changeText(field: string, v: unknown, categories: TenderPage["categories"]): string {
  if (v == null || v === "") return "empty";
  if (field.endsWith("_deadline")) return when(String(v));
  if (field === "published_estimate") return euro(v as number);
  if (field === "category_id") return categories.find((c) => c.id === v)?.name ?? String(v);
  if (field === "documents") return Array.isArray(v) ? `${v.length} link${v.length === 1 ? "" : "s"}` : "links";
  return String(v).slice(0, 120);
}

/**
 * One tender: what it is and its deadlines, the decision (Accept · Watch · Reject, then Submitted and
 * Won / Lost), its tasks, people, contacts, files, notes, pricing (pricing grants only) and history. Each
 * button shows only when the database would allow it (and the database checks again).
 */
export function TenderView({
  data,
  me,
  staff,
  nowMs,
  quote = null,
}: {
  data: TenderPage;
  me: string;
  staff: boolean;
  nowMs: number;
  /** 25A: the quotes pricing this tender, and where to start one (staff who see its opportunity). */
  quote?: { ids: { id: string; number: number }[]; newHref: string } | null;
}) {
  const router = useRouter();
  const { tender: t, rights } = data;
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [accepting, setAccepting] = useState(false);
  const [watching, setWatching] = useState(false);
  // Quick actions from the Tender Inbox open here (?decide=accept|reject|watch) — only if allowed.
  const sp = useSearchParams();
  const decide = sp.get("decide");
  const [outcome, setOutcome] = useState<"won" | "lost" | "no_bid" | null>(null);
  const wf = data.workflow;
  const { confirm, dialog } = useConfirm();
  const undecided = isUndecided(t.status);
  const ds = deadlineState(t.submission_deadline, nowMs);
  const changes = Object.entries(t.changed_fields ?? {});

  const run = async (key: string, fn: () => Promise<{ ok: boolean; error?: string; message?: string }>) => {
    setBusy(key);
    const res = await fn();
    setBusy(null);
    if (!res.ok) return void toast.error(res.error ?? "Couldn't save");
    if (res.message) toast.success(res.message);
    router.refresh();
  };

  const accept = () => setAccepting(true);
  const canDecide = undecided && rights.decide;
  useEffect(() => {
    if (!canDecide) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- opened from a link once
    if (decide === "accept" && staff && !t.cancelled_at) setAccepting(true);
    else if (decide === "reject") setRejecting(true);
    else if (decide === "watch" && staff && t.status === "new") setWatching(true);
  }, [decide, canDecide, staff, t.cancelled_at, t.status]);
  const remove = async () => {
    const ok = await confirm("Delete this tender?", { body: "Its tasks, people, contacts, files, notes and pricing go too. The audit log keeps a record." });
    if (!ok) return;
    setBusy("delete");
    const res = await deleteTender(t.id);
    setBusy(null);
    if (!res.ok) return void toast.error(res.error);
    toast.success(res.message ?? "Deleted");
    router.push("/tenders");
  };

  return (
    <div className="grid gap-5" data-tender-view data-status={t.status}>
      {t.cancelled_at && (
        <p className="flex items-start gap-2 rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-900 dark:border-red-900 dark:bg-red-950 dark:text-red-100" role="status" data-tender-cancelled>
          <Ban className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>
            The authority cancelled this tender ({when(t.cancelled_at)}). {undecided ? "Reject it, or keep watching in case it's re-issued." : "Stop work on the bid unless it's re-issued."}
          </span>
        </p>
      )}
      {changes.length > 0 && t.changed_at && (
        <details className="rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm text-blue-950 dark:border-blue-900 dark:bg-blue-950 dark:text-blue-100" data-tender-changes>
          <summary className="flex min-h-11 cursor-pointer items-center gap-2 font-medium">
            <RefreshCw className="size-4" aria-hidden /> Updated {when(t.changed_at)}: {changes.map(([k]) => FIELD_LABEL[k] ?? k).join(", ")}
          </summary>
          <ul className="mt-1 grid gap-1">
            {changes.map(([k, [from, to]]) => (
              <li key={k}>
                <span className="font-medium">{FIELD_LABEL[k] ?? k}:</span> {changeText(k, from, data.categories)} → {changeText(k, to, data.categories)}
              </li>
            ))}
          </ul>
        </details>
      )}

      {/* The decision */}
      {/* Sticky on phones while a decision is waiting, so Accept / Reject stay in reach. */}
      <div className={cn("flex flex-wrap items-center gap-2", canDecide && "sticky top-14 z-20 -mx-4 border-b bg-background/95 px-4 py-2 backdrop-blur md:static md:mx-0 md:border-0 md:bg-transparent md:p-0 md:backdrop-blur-none")} data-tender-actions data-sticky={canDecide ? "phone" : undefined}>
        <StatusBadge label={TENDER_STATUS_LABEL[t.status]} tone={TONE[TENDER_STATUS_TONE[t.status]]} size="default" srPrefix="Status" />
        {undecided && rights.decide && staff && !t.cancelled_at && (
          <Button onClick={accept} disabled={!!busy} data-tender-accept>
            <Check aria-hidden /> Accept
          </Button>
        )}
        {undecided && rights.decide && (
          <Button variant="outline" onClick={() => setRejecting(true)} disabled={!!busy} data-tender-reject>
            <ThumbsDown aria-hidden /> Reject
          </Button>
        )}
        {undecided && rights.decide && staff && t.status === "new" && (
          <Button variant="outline" onClick={() => setWatching(true)} disabled={!!busy} data-tender-watch-decide>
            <Eye aria-hidden /> Watch…
          </Button>
        )}
        <Button variant="ghost" onClick={() => run("watch", () => watchTender(t.id, !rights.watching))} disabled={!!busy} data-tender-watch={rights.watching ? "on" : "off"}>
          {rights.watching ? <EyeOff aria-hidden /> : <Eye aria-hidden />} {rights.watching ? "Stop following" : "Follow updates"}
        </Button>
        {(t.status === "rejected" || t.status === "watch") && rights.decide && staff && (
          <Button variant="ghost" onClick={() => run("new", () => setTenderStatus({ id: t.id, status: "new" }))} disabled={!!busy}>
            <RotateCcw aria-hidden /> Back to New
          </Button>
        )}
        {t.status === "accepted" && rights.submit && staff && !wf && (
          <Button onClick={() => run("submitted", () => setTenderStatus({ id: t.id, status: "submitted" }))} disabled={!!busy} data-tender-submitted>
            <Send aria-hidden /> Mark submitted
          </Button>
        )}
        {t.status === "accepted" && rights.outcome && staff && wf && (
          <Button variant="outline" onClick={() => setOutcome("no_bid")} disabled={!!busy} data-tender-nobid>
            <Hand aria-hidden /> No bid
          </Button>
        )}
        {(t.status === "accepted" || t.status === "submitted") && rights.outcome && staff && (
          <>
            <Button variant="outline" onClick={() => setOutcome("won")} disabled={!!busy} data-tender-won>
              <Trophy aria-hidden /> Won
            </Button>
            <Button variant="outline" onClick={() => setOutcome("lost")} disabled={!!busy} data-tender-lost>
              <X aria-hidden /> Lost
            </Button>
          </>
        )}
        <div className="ml-auto flex flex-wrap gap-2">
          {wf && rights.export && (
            <Button variant="outline" asChild>
              <a href={`/api/tenders/export?format=pdf&id=${t.id}`} data-tender-export="pdf">
                <FileText aria-hidden /> PDF
              </a>
            </Button>
          )}
          {rights.edit && staff && (
            <Button variant="outline" onClick={() => setEditing(true)} data-tender-edit>
              <Pencil aria-hidden /> Change details
            </Button>
          )}
          {rights.remove && staff && (
            <Button variant="ghost" onClick={remove} disabled={!!busy} aria-label="Delete tender">
              <Trash2 aria-hidden />
            </Button>
          )}
        </div>
      </div>

      {/* What it is */}
      <Card>
        <CardContent className="grid gap-4 pt-5 md:grid-cols-2">
          <dl className="grid gap-3 text-sm">
            <Row label="Reference">
              <span className="break-all">{t.reference}</span> <span className="text-muted-foreground">· {SOURCE_LABEL[t.source] ?? t.source}</span>
            </Row>
            <Row label="Authority">{t.authority ?? "—"}</Row>
            <Row label="Category">{data.categoryName ?? "—"}</Row>
            <Row label="Published estimate">
              {t.published_estimate != null ? (
                <>
                  {euro(t.published_estimate)} <span className="text-muted-foreground">excl. VAT · from the notice, not our price</span>
                </>
              ) : (
                "—"
              )}
            </Row>
            <Row label="Published">{date(t.published_on)}</Row>
            {data.customer && (
              <Row label="Client">{staff ? <Link className="text-primary underline-offset-2 hover:underline" href={`/clients/${data.customer.id}`}>{data.customer.name}</Link> : data.customer.name}</Row>
            )}
            {data.project && (
              <Row label="Project">{staff ? <Link className="text-primary underline-offset-2 hover:underline" href={`/projects/${data.project.id}`}>{data.project.name}</Link> : data.project.name}</Row>
            )}
          </dl>
          <dl className="grid content-start gap-3 text-sm">
            <Row label="Clarifications close">
              {t.clarification_deadline ? `${when(t.clarification_deadline)} · ${relativeDays(t.clarification_deadline, nowMs)}` : "—"}
            </Row>
            <Row label="Submission deadline">
              <span className={cn(ds === "today" || ds === "soon" ? "font-semibold text-red-700 dark:text-red-300" : ds === "week" ? "text-amber-800 dark:text-amber-300" : undefined)} data-deadline={ds}>
                {t.submission_deadline ? `${when(t.submission_deadline)} · ${relativeDays(t.submission_deadline, nowMs)}` : "—"}
              </span>
            </Row>
            <Row label="Notice">
              {t.url ? (
                <a href={t.url} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex min-h-11 items-center gap-1 break-all text-primary underline-offset-2 hover:underline" data-tender-url>
                  Open the notice <ExternalLink className="size-4 shrink-0" aria-hidden />
                </a>
              ) : (
                "—"
              )}
            </Row>
            {t.documents?.length > 0 && (
              <Row label="Documents">
                <ul className="grid">
                  {t.documents.map((d, i) => (
                    <li key={i}>
                      <a href={d.url} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex min-h-11 items-center gap-1 break-all text-primary underline-offset-2 hover:underline">
                        {d.name} <ExternalLink className="size-4 shrink-0" aria-hidden />
                      </a>
                    </li>
                  ))}
                </ul>
              </Row>
            )}
            {(t.fit_score != null || t.fit_reason) && (
              <Row label="Why it fits">
                {t.fit_score != null && <span className="font-medium">{t.fit_score}/100 </span>}
                {t.fit_reason}
              </Row>
            )}
            {t.status === "no_bid" && !wf?.outcome && <Row label="No bid">{t.decision_note ?? "—"}</Row>}
            {t.status === "rejected" && (
              <Row label="Rejected">
                {REJECT_LABEL[t.reject_reason ?? ""] ?? t.reject_reason}
                {t.decision_note ? ` — ${t.decision_note}` : ""}
                {t.decided_by && data.names[t.decided_by] ? ` · ${data.names[t.decided_by]}` : ""}
              </Row>
            )}
            {data.opportunity && (
              <Row label="Opportunity">
                <Link className="text-primary underline-offset-2 hover:underline" href={`/crm/opportunities/${data.opportunity.id}`} data-tender-opportunity>
                  OPP-{data.opportunity.number}
                </Link>
              </Row>
            )}
            {quote && (
              <Row label="Quote">
                <span className="flex flex-wrap items-center gap-x-3 gap-y-1" data-tender-quote>
                  {quote.ids.map((q) => (
                    <Link key={q.id} className="text-primary underline-offset-2 hover:underline" href={`/crm/quotes/${q.id}`}>
                      QUO-{q.number}
                    </Link>
                  ))}
                  <Link className="inline-flex min-h-11 items-center text-primary underline-offset-2 hover:underline" href={quote.newHref}>
                    {quote.ids.length ? "Another quote" : "Price as a quote"}
                  </Link>
                </span>
              </Row>
            )}
            {!data.opportunity && t.opportunity_id && <Row label="Opportunity">Made when it was accepted</Row>}
          </dl>
        </CardContent>
      </Card>

      <TenderSections data={data} me={me} staff={staff} nowMs={nowMs} />

      {editing && <TenderDialog tender={t} categories={data.categories} onClose={() => setEditing(false)} />}
      {rejecting && <RejectDialog id={t.id} onClose={() => setRejecting(false)} onDone={() => router.refresh()} />}
      {accepting && <AcceptDialog data={data} nowMs={nowMs} onClose={() => setAccepting(false)} onDone={(opp) => (router.refresh(), opp && toast.message("Opportunity ready", { action: { label: "Open", onClick: () => router.push(`/crm/opportunities/${opp}`) } }))} />}
      {watching && <WatchDialog data={data} me={me} nowMs={nowMs} onClose={() => setWatching(false)} onDone={() => router.refresh()} />}
      {outcome && wf && <OutcomeDialog2 id={t.id} outcome={outcome} existing={wf.outcome} onClose={() => setOutcome(null)} onDone={() => router.refresh()} />}
      {outcome && !wf && outcome !== "no_bid" && <OutcomeDialog id={t.id} outcome={outcome} onClose={() => setOutcome(null)} onDone={() => router.refresh()} />}
      {dialog}
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-0.5">
      <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="break-words">{children}</dd>
    </div>
  );
}

/** Accept, with what it will make shown first (24E): the opportunity, its owner, the checklist and six tasks. */
function AcceptDialog({ data, nowMs, onClose, onDone }: { data: TenderPage; nowMs: number; onClose: () => void; onDone: (opportunityId: string | null) => void }) {
  const { tender: t } = data;
  const [busy, setBusy] = useState(false);
  const plan = acceptPlan(t, nowMs);
  const owner = t.owner_id ? (data.names[t.owner_id] ?? "the tender's owner") : null;
  const approver = t.approver_id ? (data.names[t.approver_id] ?? "the approver") : null;
  const templates = data.workflow?.templates ?? [];
  const template = templates.find((x) => x.category_id && x.category_id === t.category_id) ?? templates.find((x) => !x.category_id) ?? null;
  // A date already gone (a tight deadline) is made as it is — the task starts overdue. Say so.
  const day = (iso: string | null) => (iso ? `${when(iso)}${Date.parse(iso) < nowMs ? " (already past — starts overdue)" : ""}` : "no date yet");
  const submit = async () => {
    setBusy(true);
    const res = await acceptTender(t.id);
    setBusy(false);
    if (!res.ok) return void toast.error(res.error);
    toast.success(res.message ?? "Accepted");
    onClose();
    onDone(res.data?.opportunityId ?? null);
  };
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent title="Accept this tender?" description="Accepting makes all of this at once. Check it first — dates and people can be changed afterwards.">
        <div className="grid gap-3 text-sm" data-accept-preview>
          <section className="rounded-xl border p-3">
            <h3 className="font-medium">1 opportunity in the Pipeline</h3>
            <p className="text-muted-foreground">
              “{plan.opportunity.title}” · stage {plan.opportunity.stage} · expected close {plan.opportunity.expectedClose ? when(plan.opportunity.expectedClose) : "—"} · source Tender
            </p>
            <p className="mt-1" data-accept-owner>
              Owner: <b>{owner ?? "you"}</b>
              {owner ? <span className="text-muted-foreground"> (from the category routing — if they don&apos;t have CRM, it&apos;s you)</span> : <span className="text-muted-foreground"> (no owner routed for this category)</span>}
            </p>
          </section>
          <section className="rounded-xl border p-3">
            <h3 className="font-medium">Submission checklist</h3>
            <p className="text-muted-foreground">{template ? `Filled in from “${template.name}”.` : data.workflow ? "No checklist template yet — add items on the tender." : "Comes with database update 0079."}</p>
          </section>
          <section className="rounded-xl border p-3">
            <h3 className="font-medium">6 tasks</h3>
            <ol className="mt-1 grid gap-1">
              {plan.tasks.map((k) => (
                <li key={k.kind} className="flex flex-wrap justify-between gap-x-3" data-accept-task={k.kind}>
                  <span>{k.title}</span>
                  <span className="text-muted-foreground">
                    {day(k.due)} · {k.who === "approver" ? (approver ?? owner ?? "you") : (owner ?? "you")}
                  </span>
                </li>
              ))}
            </ol>
          </section>
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={busy} data-accept-confirm>
            <Check aria-hidden /> Accept and create
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Watch (24E): not now, look again on a date — a "Revisit" task on that day, for you. */
function WatchDialog({ data, me, nowMs, onClose, onDone }: { data: TenderPage; me: string; nowMs: number; onClose: () => void; onDone: () => void }) {
  const { tender: t } = data;
  const [date, setDate] = useState(() => defaultRevisit(t, nowMs));
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    const res = await watchTender(t.id, true);
    if (!res.ok) {
      setBusy(false);
      return void toast.error(res.error);
    }
    const task = date ? await saveTask({ tender_id: t.id, title: "Revisit: accept or reject this tender", due_at: `${date}T09:00`, assignee_id: me }) : { ok: true };
    setBusy(false);
    if (!task.ok) toast.warning("Watching — but the revisit reminder couldn't be added (you can't change this tender's tasks).");
    else toast.success(date ? `Watching — revisit on ${when(`${date}T09:00`)}` : "Watching");
    onClose();
    onDone();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent title="Watch this tender" description="Not a yes or a no yet. It stays in To decide; you get its updates and a reminder to look again.">
        <label className="grid gap-1 text-sm font-medium" htmlFor="watch-date">
          Revisit on
          <Input id="watch-date" type="date" value={date} min={new Date(nowMs).toISOString().slice(0, 10)} max={t.submission_deadline?.slice(0, 10)} onChange={(e) => setDate(e.target.value)} data-watch-date />
        </label>
        <p className="text-xs text-muted-foreground">A task “Revisit” on that day, assigned to you — on My Work and Today.</p>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={busy} data-watch-confirm>
            <Eye aria-hidden /> Watch
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function RejectDialog({ id, onClose, onDone }: { id: string; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    if (!reason) return setError("Choose why it's rejected");
    setBusy(true);
    const res = await rejectTender({ id, reason, note });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    toast.success("Rejected");
    onClose();
    onDone();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Reject this tender" description="Say why, so the team learns which tenders to skip.">
        <label className="grid gap-1 text-sm font-medium" htmlFor="rej-reason">
          Why *
          <NativeSelect id="rej-reason" value={reason} onChange={(e) => setReason(e.target.value)} aria-invalid={!!error && !reason} data-reject-reason>
            <option value="">Choose…</option>
            {REJECT_REASONS.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </NativeSelect>
        </label>
        <label className="grid gap-1 text-sm font-medium" htmlFor="rej-note">
          Note
          <Textarea id="rej-note" rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Team fully booked in March" />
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
          <Button onClick={submit} disabled={busy || !reason} data-reject-confirm>
            Reject
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function OutcomeDialog({ id, outcome, onClose, onDone }: { id: string; outcome: "won" | "lost"; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const list = outcome === "won" ? WON_REASONS : LOST_REASONS;
  const submit = async () => {
    if (!reason) return setError(`Choose why it was ${outcome}`);
    setBusy(true);
    const res = await setTenderStatus({ id, status: outcome, reason, note });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    toast.success(outcome === "won" ? "Marked won — its opportunity too" : "Marked lost — its opportunity too");
    onClose();
    onDone();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={outcome === "won" ? "We won it" : "We lost it"} description="Its CRM opportunity moves to the same result.">
        <label className="grid gap-1 text-sm font-medium" htmlFor="out-reason">
          Why *
          <NativeSelect id="out-reason" value={reason} onChange={(e) => setReason(e.target.value)} data-outcome-reason>
            <option value="">Choose…</option>
            {list.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </NativeSelect>
        </label>
        <label className="grid gap-1 text-sm font-medium" htmlFor="out-note">
          Note
          <Textarea id="out-note" rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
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
