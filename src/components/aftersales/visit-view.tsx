"use client";

import { MarkedBadge, MarkUpButton } from "@/components/markup/markup";
import { PendingTray } from "@/components/markup/pending-tray";
import { isMarkedName } from "@/lib/markup";
import { getLocation } from "@/lib/geo";
import { ArrowLeft, Camera, Car, CheckCircle2, CloudOff, FileText, Loader2, Mail, Monitor, Pause, Play, Plus, RotateCcw, Square, TimerReset, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useSyncOptional } from "@/components/diary/outbox-provider";
import { onQueuesChange, visitQueue, type QueuedVisitChange, type VisitAction, type VisitChangeBody } from "@/lib/offline/quick-queue";
import { toast } from "sonner";
import { reopenVisit, resendVisitReport, signVisit } from "@/app/(app)/aftersales/visit-actions";
import { remote } from "@/lib/offline/remote";
import { RemoteDetails, RemoteFinishDialog, RemoteTimeDialog, removeAddedTime } from "@/components/aftersales/remote-visit";
import { SignaturePad } from "@/components/aftersales/signature-pad";
import { uploadTicketFile } from "@/components/aftersales/ticket-view";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { hm } from "@/lib/attendance";
import type { VisitDetail, VisitLog } from "@/lib/data/visits";
import { cn } from "@/lib/utils";
import { LOG_KIND, REMOTE_METHOD } from "@/lib/visits";

type Action = VisitAction;
type Material = VisitDetail["materials"][number];
type Queued = VisitChangeBody;

const day = (iso: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "Europe/Malta" }).format(new Date(iso));
const time = (iso: string) => new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Malta" }).format(new Date(iso));
const KIND = LOG_KIND;
const position = async (): Promise<{ lat: number; lng: number } | null> => {
  const res = await getLocation({ timeoutMs: 10000, maxAgeMs: 60000 });
  return res.ok ? { lat: res.fix.lat, lng: res.fix.lng } : null;
};

/** Sends one change now. false = no signal (keep it for later); a string = the server refused it. */
async function send(visitId: string, item: Queued): Promise<boolean | string> {
  try {
    // Sent with its own timeout (not queued behind page navigation): no answer in time → kept on the phone.
    const res =
      item.type === "action"
        ? await remote("visitAction", { visit_id: visitId, action: item.action, at: item.at, lat: item.lat, lng: item.lng, client_ref: item.ref }, 15_000)
        : item.type === "work"
          ? await remote("saveWorkDone", { visitId, text: item.text }, 15_000)
          : item.type === "material"
            ? await remote("saveMaterial", { ...item.m, visit_id: visitId }, 15_000)
            : await remote("removeMaterial", item.id, 15_000);
    if (!res.ok && res.error === "SIGNED_OUT") return false;
    return res.ok ? true : res.error;
  } catch {
    return false;
  }
}

/** The person's own timer state from the logs. */
function myState(logs: VisitLog[], meId: string): "idle" | VisitLog["kind"] | "finished" {
  const mine = logs.filter((l) => l.user_id === meId);
  if (!mine.length) return "idle";
  const open = mine.find((l) => !l.ended_at);
  return open ? open.kind : "finished";
}

export function VisitView({
  visit,
  ticket,
  meId,
  meName,
  canWork,
  isManager,
  nowMs,
}: {
  visit: VisitDetail;
  ticket: { id: string; number: number; ref: string; subject: string; customer: string | null };
  meId: string;
  meName: string;
  canWork: boolean;
  isManager: boolean;
  nowMs: number;
}) {
  const router = useRouter();
  const locked = visit.status === "signed";
  const remote = visit.mode === "remote";
  const [addingTime, setAddingTime] = useState(false);
  const [method, setMethod] = useState(visit.remote_method);
  const editable = canWork && !locked;
  const [logs, setLogs] = useState<VisitLog[]>(visit.logs);
  const [work, setWork] = useState(visit.work_done ?? "");
  const [materials, setMaterials] = useState<Material[]>(visit.materials);
  const [draft, setDraft] = useState({ description: "", quantity: "1", unit: "" });
  // Changes saved on this phone for this visit (sent in order by the Sync Centre; Prompt 20).
  const sync = useSyncOptional();
  const [waitingChanges, setWaitingChanges] = useState<QueuedVisitChange[]>([]);
  useEffect(() => {
    const read = () => setWaitingChanges(visitQueue.forVisit(meId, visit.id));
    read();
    return onQueuesChange(read);
  }, [meId, visit.id]);
  const queued = waitingChanges.length;
  const stuck = waitingChanges.filter((c) => c.status === "conflict" || c.status === "failed").length;
  const [pending, setPending] = useState<{ role: "photo_before" | "photo_after" | "photo"; files: File[] } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [now, setNow] = useState(nowMs);
  const [signing, setSigning] = useState(false);
  const [reopening, setReopening] = useState(false);
  const workSaved = useRef(visit.work_done ?? "");
  const state = myState(logs, meId);

  // Clock for the running timer.
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(t);
  }, []);

  /** Send now; with no signal keep it on the phone. */
  const submit = async (item: Queued) => {
    // Earlier changes to this visit still waiting: this one joins the line, so the order is kept.
    const behind = visitQueue.forVisit(meId, visit.id).length > 0;
    const r = navigator.onLine && !behind ? await send(visit.id, item) : false;
    if (r === true) return true;
    if (typeof r === "string") {
      toast.error(r);
      return false;
    }
    visitQueue.add(meId, visit.id, item, { label: `${ticket.ref} · Visit ${visit.number}${ticket.customer ? ` · ${ticket.customer}` : ""}`, href: `/aftersales/tickets/${ticket.number}/visits/${visit.id}` });
    if (behind && navigator.onLine) sync?.kick();
    else toast.warning("No signal — saved on this phone, it sends by itself when you're back online.");
    return true;
  };

  const act = async (action: Action) => {
    setBusy(action);
    const pos = await position();
    const at = new Date().toISOString();
    const ok = await submit({ type: "action", action, at, lat: pos?.lat ?? null, lng: pos?.lng ?? null, ref: crypto.randomUUID() });
    setBusy(null);
    if (!ok) return;
    // Show it straight away (the server has the same rules).
    setLogs((ls) => {
      const closed = ls.map((l) => (l.user_id === meId && !l.ended_at ? { ...l, ended_at: at } : l));
      if (action === "finish") return closed;
      const kind = action === "pause" ? "pause" : remote ? "remote" : action === "travel" ? "travel" : "onsite";
      return [...closed, { id: crypto.randomUUID(), user_id: meId, who: meName, kind, started_at: at, ended_at: null, manual: false }];
    });
    router.refresh();
  };

  const saveWork = async () => {
    if (work === workSaved.current) return;
    workSaved.current = work;
    await submit({ type: "work", text: work });
  };

  const minutes = (kind: VisitLog["kind"]) =>
    Math.round(logs.filter((l) => l.kind === kind).reduce((n, l) => n + ((l.ended_at ? Date.parse(l.ended_at) : now) - Date.parse(l.started_at)) / 60000, 0));
  const running = logs.find((l) => l.user_id === meId && !l.ended_at);

  return (
    <div className="grid gap-4">
      <Link href={`/aftersales/tickets/${ticket.number}`} className="inline-flex h-11 items-center gap-1 justify-self-start text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> {ticket.ref}
      </Link>
      <header>
        <p className="flex flex-wrap items-center gap-x-2 text-sm font-semibold text-muted-foreground">
          {remote && (
            <span className="inline-flex h-6 items-center gap-1 rounded-full bg-sky-500/15 px-2 text-xs font-semibold text-sky-800 dark:text-sky-300">
              <Monitor className="size-3.5" aria-hidden /> Remote support
            </span>
          )}
          {ticket.ref} · Visit {visit.number}
          {visit.version > 1 ? ` (version ${visit.version})` : ""}
        </p>
        <h1 className="text-xl font-bold">{ticket.subject}</h1>
        {ticket.customer && <p className="text-muted-foreground">{ticket.customer}</p>}
        {/* The visit (this trip), apart from the ticket (the problem): when, who, and whether it's signed. */}
        <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-sm" data-visit-model>
          <dt className="text-muted-foreground">Date &amp; time</dt>
          <dd>{`${day(visit.created_at)} ${time(visit.created_at)}`}</dd>
          <dt className="text-muted-foreground">{visit.people.length === 1 ? "Technician" : "Technicians"}</dt>
          <dd className="min-w-0 break-words">{visit.people.length ? visit.people.join(", ") : "—"}</dd>
          <dt className="text-muted-foreground">Sign-off</dt>
          <dd>{visit.status === "signed" ? (remote ? "Finished" : `Signed${visit.customer_name ? ` by ${visit.customer_name}` : ""}`) : remote ? "Not finished yet (no signature needed)" : "Not signed yet"}</dd>
        </dl>
      </header>

      {queued > 0 && (
        <Link href="/sync" data-visit-queued={stuck ? "attention" : "waiting"} className={cn("flex min-h-11 items-center gap-2 rounded-lg px-3 py-2 text-sm", stuck ? "bg-destructive/10 text-red-800 dark:text-red-300" : "bg-warning/15")}>
          <CloudOff className="size-4 shrink-0" aria-hidden />
          <span className="flex-1">
            {stuck
              ? `${stuck} ${stuck === 1 ? "change" : "changes"} to this visit couldn't be saved and ${stuck === 1 ? "needs" : "need"} your attention.`
              : `${queued} ${queued === 1 ? "change is" : "changes are"} saved on this device and ${queued === 1 ? "sends" : "send"} by itself.`}
          </span>
          <span className="shrink-0 font-semibold underline">Sync Centre</span>
        </Link>
      )}
      {locked && (
        <Card className="border-success/40 bg-success/5" data-signoff>
          <CardContent className="grid gap-2 p-4">
            <h2 className="text-base font-semibold">Sign-off</h2>
            <p className="flex items-center gap-2 font-semibold text-success">
              <CheckCircle2 className="size-5" aria-hidden /> {remote ? "Finished" : "Signed"}
              {visit.signed_at ? ` · ${time(visit.signed_at)}` : ""} — locked
            </p>
            <p className="text-sm">
              {remote
                ? visit.customer_name
                  ? `Confirmed with ${visit.customer_name}`
                  : "Given remotely — no signature needed"
                : visit.customer_absent_reason
                  ? `Customer didn't sign: ${visit.customer_absent_reason}`
                  : `Signed by ${visit.customer_name ?? "the customer"}`}
            </p>
            <div className="flex flex-wrap gap-2">
              {visit.report_file_id && (
                <Button asChild variant="outline">
                  <a href={`/api/aftersales-files/${visit.report_file_id}`} target="_blank" rel="noreferrer">
                    <FileText aria-hidden /> {remote ? "Remote support report (PDF)" : "Service report (PDF)"}
                  </a>
                </Button>
              )}
              {canWork && (
                <Button
                  variant="ghost"
                  disabled={!!busy}
                  onClick={async () => {
                    setBusy("email");
                    const res = await resendVisitReport(visit.id);
                    setBusy(null);
                    if (!res.ok) return void toast.error(res.error);
                    if (res.data!.emailedTo) toast.success(`Emailed to ${res.data!.emailedTo}`);
                    else toast.error(res.data!.emailError ?? "Couldn't email it");
                    router.refresh();
                  }}
                >
                  {busy === "email" ? <Loader2 className="animate-spin" aria-hidden /> : <Mail aria-hidden />} {visit.emailed_at ? "Email again" : "Email to customer"}
                </Button>
              )}
              {isManager && (
                <Button variant="ghost" onClick={() => setReopening(true)}>
                  <RotateCcw aria-hidden /> Reopen
                </Button>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              {visit.emailed_at ? `Emailed to ${visit.email_to} at ${time(visit.emailed_at)}.` : visit.email_error ? `Not emailed: ${visit.email_error}` : "Not emailed yet."}
            </p>
          </CardContent>
        </Card>
      )}
      {!locked && visit.reopened_reason && <p className="rounded-lg bg-muted px-3 py-2 text-sm">Reopened: {visit.reopened_reason}</p>}

      {remote && <RemoteDetails visitId={visit.id} method={method} reference={visit.remote_ref} editable={editable} onMethod={setMethod} />}

      {/* Timer */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center justify-between text-base">
            {remote ? "Time" : "Travel & arrival"}
            <span className="text-sm font-normal tabular-nums text-muted-foreground">
              {remote ? `Remote ${hm(minutes("remote"))}` : `Travel ${hm(minutes("travel"))} · On site ${hm(minutes("onsite"))}`}
            </span>
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3">
          {editable && (
            <>
              {running && (
                <p className={cn("text-center text-lg font-semibold", running.kind === "pause" ? "text-amber-700 dark:text-amber-300" : "text-primary")}>
                  {KIND[running.kind]} since {time(running.started_at)} · {hm((now - Date.parse(running.started_at)) / 60000)}
                </p>
              )}
              <div className="grid grid-cols-2 gap-2">
                {!remote && (state === "idle" || state === "finished") && (
                  <Button variant="outline" className="h-14" disabled={!!busy} onClick={() => act("travel")}>
                    {busy === "travel" ? <Loader2 className="animate-spin" aria-hidden /> : <Car aria-hidden />} On my way
                  </Button>
                )}
                {(state === "idle" || state === "travel" || state === "finished") && (
                  <Button className="h-14 bg-success text-white hover:bg-success/90" disabled={!!busy} onClick={() => act("start")}>
                    {busy === "start" ? <Loader2 className="animate-spin" aria-hidden /> : <Play aria-hidden />} {remote ? (state === "finished" ? "Start timer again" : "Start timer") : state === "finished" ? "Start again" : "Start job"}
                  </Button>
                )}
                {remote && state !== "remote" && state !== "pause" && (
                  <Button variant="outline" className="h-14" disabled={!!busy} onClick={() => setAddingTime(true)}>
                    <TimerReset aria-hidden /> Add time afterwards
                  </Button>
                )}
                {(state === "onsite" || state === "remote") && (
                  <Button variant="outline" className="h-14" disabled={!!busy} onClick={() => act("pause")}>
                    {busy === "pause" ? <Loader2 className="animate-spin" aria-hidden /> : <Pause aria-hidden />} Pause
                  </Button>
                )}
                {state === "pause" && (
                  <Button className="h-14" disabled={!!busy} onClick={() => act("resume")}>
                    {busy === "resume" ? <Loader2 className="animate-spin" aria-hidden /> : <Play aria-hidden />} Resume
                  </Button>
                )}
                {(state === "onsite" || state === "pause" || state === "travel" || state === "remote") && (
                  <Button variant="outline" className="h-14 text-destructive" disabled={!!busy} onClick={() => act("finish")}>
                    {busy === "finish" ? <Loader2 className="animate-spin" aria-hidden /> : <Square aria-hidden />} {remote ? "Stop timer" : "Finish"}
                  </Button>
                )}
              </div>
            </>
          )}
          {logs.length > 0 ? (
            <ol className="grid gap-1 text-sm">
              {logs.map((l) => (
                <li key={l.id} className="flex flex-wrap gap-x-2">
                  <span className="w-20 font-medium">{KIND[l.kind]}</span>
                  <span className="tabular-nums">
                    {l.manual && day(l.started_at) !== day(new Date(now).toISOString()) ? `${day(l.started_at)} ` : ""}
                    {time(l.started_at)} – {l.ended_at ? time(l.ended_at) : "now"}
                  </span>
                  <span className="text-muted-foreground">
                    · {l.who}
                    {l.manual ? " · added afterwards" : ""}
                  </span>
                  {editable && l.manual && l.user_id === meId && (
                    <button
                      type="button"
                      className="-my-2 ml-auto inline-flex h-11 items-center px-2 text-xs font-medium text-destructive hover:underline md:h-auto md:my-0"
                      onClick={async () => {
                        if (await removeAddedTime(l.id)) setLogs((ls) => ls.filter((x) => x.id !== l.id));
                      }}
                    >
                      Remove
                    </button>
                  )}
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-sm text-muted-foreground">
              {remote ? "Press Start timer when the call or session begins — or Add time afterwards if it's already done." : "Press On my way when you leave, and Start job when you arrive."}
            </p>
          )}
        </CardContent>
      </Card>

      {/* Work done */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Work done</CardTitle>
        </CardHeader>
        <CardContent>
          {editable ? (
            <Textarea
              value={work}
              onChange={(e) => setWork(e.target.value)}
              onBlur={() => void saveWork()}
              maxLength={8000}
              className="min-h-28"
              placeholder={
                remote
                  ? "What was the problem and what did you do? e.g. Logged in over AnyDesk, reset the PBX trunk and tested incoming calls."
                  : "What was the fault and what did you do? e.g. Replaced the faulty smoke detector in zone 3 and tested the panel."
              }
              aria-label="Work done"
            />
          ) : (
            <p className="whitespace-pre-wrap text-sm">{work || "—"}</p>
          )}
        </CardContent>
      </Card>

      {/* Materials */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Materials used</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3">
          {materials.length > 0 ? (
            <ul className="grid divide-y rounded-lg border">
              {materials.map((m) => (
                <li key={m.id} className="flex min-h-11 items-center gap-3 px-3 py-1.5 text-sm">
                  <span className="w-20 shrink-0 font-semibold tabular-nums">
                    {m.quantity}
                    {m.unit ? ` ${m.unit}` : ""}
                  </span>
                  <span className="min-w-0 flex-1">{m.description}</span>
                  {editable && (
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Remove ${m.description}`}
                      onClick={async () => {
                        if (await submit({ type: "remove", id: m.id })) setMaterials((ms) => ms.filter((x) => x.id !== m.id));
                      }}
                    >
                      <Trash2 aria-hidden />
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">No materials yet.</p>
          )}
          {editable && (
            <form
              className="grid grid-cols-[1fr_5rem_5rem] gap-2 sm:grid-cols-[1fr_6rem_6rem_auto]"
              onSubmit={async (e) => {
                e.preventDefault();
                const quantity = Number(draft.quantity.replace(",", "."));
                if (!draft.description.trim()) return void toast.error("Write the material");
                if (!Number.isFinite(quantity) || quantity <= 0) return void toast.error("Quantity must be more than 0");
                const m = { id: crypto.randomUUID(), description: draft.description.trim(), quantity, unit: draft.unit.trim() || null };
                if (await submit({ type: "material", m })) {
                  setMaterials((ms) => [...ms, m]);
                  setDraft({ description: "", quantity: "1", unit: "" });
                }
              }}
            >
              <Input value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} maxLength={300} placeholder="e.g. Optical smoke detector" aria-label="Material" />
              <Input value={draft.quantity} onChange={(e) => setDraft({ ...draft, quantity: e.target.value })} inputMode="decimal" aria-label="Quantity" />
              <Input value={draft.unit} onChange={(e) => setDraft({ ...draft, unit: e.target.value })} maxLength={20} placeholder="pcs, m…" aria-label="Unit" />
              <Button type="submit" variant="outline" className="col-span-3 sm:col-span-1">
                <Plus aria-hidden /> Add
              </Button>
            </form>
          )}
        </CardContent>
      </Card>

      {/* Photos */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">{remote ? "Screenshots and photos" : "Photos"}</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3">
          {visit.photos.length > 0 ? (
            <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
              {visit.photos.map((p) => (
                <li key={p.id} className="relative">
                  <a href={`/api/aftersales-files/${p.id}`} target="_blank" rel="noreferrer" className="grid gap-1 text-xs">
                    {/* eslint-disable-next-line @next/next/no-img-element -- private file through our own link */}
                    <img src={`/api/aftersales-files/${p.id}`} alt={p.file_name} className="aspect-square w-full rounded-lg border object-cover" loading="lazy" />
                    <span className="flex items-center gap-1 text-muted-foreground">
                      {p.role === "photo_before" ? "Before" : p.role === "photo_after" ? "After" : "Photo"}
                      {isMarkedName(p.file_name) && <MarkedBadge />}
                    </span>
                  </a>
                  {/* A new marked copy on this visit, same Before/After; the original stays. */}
                  {editable && (
                    <MarkUpButton
                      overlay
                      className="absolute right-1 top-1"
                      source={{ url: `/api/aftersales-files/${p.id}`, name: p.file_name }}
                      onMarked={async (m) => {
                        const role = p.role === "photo_before" || p.role === "photo_after" ? p.role : "photo";
                        if (await uploadTicketFile(ticket.id, m, null, { visit_id: visit.id, file_role: role })) {
                          toast.success("Marked copy added — the original is kept.");
                          router.refresh();
                        }
                      }}
                    />
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">No photos yet.</p>
          )}
          {editable && (
            <div className="grid grid-cols-2 gap-2">
              {(remote ? (["photo"] as const) : (["photo_before", "photo_after"] as const)).map((role) => (
                <label key={role} className={cn("flex h-12 cursor-pointer items-center justify-center gap-2 rounded-lg border text-sm font-medium hover:bg-accent", busy === role && "opacity-60")}>
                  {busy === role ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Camera className="size-4" aria-hidden />}
                  {role === "photo_before" ? "Before photo" : role === "photo_after" ? "After photo" : "Add screenshot"}
                  <input
                    type="file"
                    accept="image/*"
                    capture={remote ? undefined : "environment"}
                    multiple
                    className="sr-only"
                    disabled={!!busy}
                    onChange={(e) => {
                      const files = Array.from(e.target.files ?? []).slice(0, 6);
                      e.target.value = "";
                      if (!files.length) return;
                      // Shown first, so a photo can be marked up before it's added (Prompt 17).
                      setPending((p) => ({ role, files: p?.role === role ? [...p.files, ...files].slice(0, 12) : files }));
                    }}
                  />
                </label>
              ))}
            </div>
          )}
          {editable && pending && (
            <PendingTray
              files={pending.files}
              onChange={(files) => setPending(files.length ? { ...pending, files } : null)}
              sending={busy === pending.role}
              max={12}
              sendLabel={`Add ${pending.files.length} ${pending.role === "photo_before" ? "before" : pending.role === "photo_after" ? "after" : ""} photo${pending.files.length === 1 ? "" : "s"}`.replace("  ", " ")}
              onSend={async () => {
                if (!navigator.onLine) return void toast.error("Photos need signal — keep them here and add them when you're back online.");
                const { role, files } = pending;
                setBusy(role);
                // Only the ones that didn't go stay in the tray, so trying again never sends a photo twice.
                const left: File[] = [];
                for (const f of files) if (!(await uploadTicketFile(ticket.id, f, null, { visit_id: visit.id, file_role: role }))) left.push(f);
                setBusy(null);
                setPending(left.length ? { role, files: left } : null);
                router.refresh();
              }}
            />
          )}
        </CardContent>
      </Card>

      {editable && (
        <Card data-signoff>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Sign-off</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3">
            <p className="text-sm text-muted-foreground">
              {remote
                ? "When the support is done, confirm it here. No signature is needed; the visit then locks."
                : "When the work is done, the customer signs here on the phone (or you say why they couldn't). The visit then locks and the report is emailed to them."}
            </p>
        <Button
          className="h-14 text-lg"
          onClick={async () => {
            await saveWork();
            if (!work.trim()) return void toast.error("Write the work done first");
            if (remote && !method) return void toast.error("Choose how the support was given");
            if (remote && !logs.some((l) => l.kind === "remote")) return void toast.error("Log the time first — use the timer or Add time afterwards");
            setSigning(true);
          }}
        >
          {remote ? "Confirm & finish" : "Finish and sign"}
        </Button>
          </CardContent>
        </Card>
      )}

      {addingTime && (
        <RemoteTimeDialog
          visitId={visit.id}
          onClose={() => setAddingTime(false)}
          onAdded={(log) => {
            setLogs((ls) => [...ls, { ...log, user_id: meId, who: meName }].sort((a, b) => a.started_at.localeCompare(b.started_at)));
            setAddingTime(false);
            router.refresh();
          }}
        />
      )}
      {signing && remote && (
        <RemoteFinishDialog
          visitId={visit.id}
          summary={{ minutes: minutes("remote"), method: method ? REMOTE_METHOD[method].label : null, work, materials: materials.length }}
          onClose={() => setSigning(false)}
          onDone={() => {
            setSigning(false);
            router.refresh();
          }}
        />
      )}

      {signing && !remote && (
        <SignDialog
          visitId={visit.id}
          summary={{ travel: minutes("travel"), onsite: minutes("onsite"), work, materials }}
          customerDefault={ticket.customer}
          meName={meName}
          onClose={() => setSigning(false)}
          onDone={() => {
            setSigning(false);
            router.refresh();
          }}
        />
      )}
      {reopening && <ReopenDialog visitId={visit.id} onClose={() => setReopening(false)} onDone={() => (setReopening(false), router.refresh())} />}
    </div>
  );
}

function SignDialog({
  visitId,
  summary,
  customerDefault,
  meName,
  onClose,
  onDone,
}: {
  visitId: string;
  summary: { travel: number; onsite: number; work: string; materials: Material[] };
  customerDefault: string | null;
  meName: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const [name, setName] = useState("");
  const [customerSig, setCustomerSig] = useState<string | null>(null);
  const [techSig, setTechSig] = useState<string | null>(null);
  const [absent, setAbsent] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent title="Sign off the visit" description="Show this to the customer. Once signed it's locked, and the report is emailed to them." className="max-w-lg">
        <div className="grid gap-1 rounded-lg bg-muted p-3 text-sm">
          <p>
            <b>Time:</b> travel {hm(summary.travel)} · on site {hm(summary.onsite)}
          </p>
          <p className="whitespace-pre-wrap">
            <b>Work done:</b> {summary.work}
          </p>
          {summary.materials.length > 0 && (
            <p>
              <b>Materials:</b> {summary.materials.map((m) => `${m.quantity}${m.unit ? ` ${m.unit}` : ""} ${m.description}`).join("; ")}
            </p>
          )}
        </div>
        {!absent ? (
          <>
            <label className="grid gap-1.5 text-sm font-medium">
              Customer&apos;s name
              <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder={customerDefault ? `e.g. someone at ${customerDefault}` : "Full name"} />
            </label>
            <SignaturePad label="Customer's signature" onChange={setCustomerSig} />
          </>
        ) : (
          <label className="grid gap-1.5 text-sm font-medium">
            Why couldn&apos;t the customer sign?
            <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="e.g. Nobody on site, keys left with the guard" />
          </label>
        )}
        <button type="button" className="h-11 justify-self-start text-sm text-primary hover:underline" onClick={() => setAbsent((a) => !a)}>
          {absent ? "The customer can sign after all" : "The customer isn't available to sign"}
        </button>
        <SignaturePad label={`Technician's signature (${meName})`} onChange={setTechSig} />
        <Button
          className="h-12"
          disabled={busy || !techSig || (absent ? reason.trim().length < 3 : !name.trim() || !customerSig)}
          onClick={async () => {
            if (!navigator.onLine) return void toast.error("Signing needs signal. Keep this screen open and try again when you're back online.");
            setBusy(true);
            const pos = await position();
            const res = await signVisit({
              visit_id: visitId,
              customer_name: absent ? null : name,
              customer_signature: absent ? null : customerSig,
              absent_reason: absent ? reason : null,
              technician_signature: techSig,
              lat: pos?.lat ?? null,
              lng: pos?.lng ?? null,
            });
            setBusy(false);
            if (!res.ok) return void toast.error(res.error);
            if (res.data!.emailedTo) toast.success(`Signed — report emailed to ${res.data!.emailedTo}`);
            else toast.warning(`Signed and the report is saved — but it wasn't emailed: ${res.data!.emailError}`);
            onDone();
          }}
        >
          {busy && <Loader2 className="animate-spin" aria-hidden />} Sign and lock
        </Button>
      </DialogContent>
    </Dialog>
  );
}

function ReopenDialog({ visitId, onClose, onDone }: { visitId: string; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Reopen this visit?" description="It can be changed and must be signed again. The signed report stays on the ticket; the new one is a new version.">
        <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="Why? (kept in the audit log)" aria-label="Reason" />
        <Button
          disabled={busy || reason.trim().length < 3}
          onClick={async () => {
            setBusy(true);
            const res = await reopenVisit(visitId, reason);
            setBusy(false);
            if (!res.ok) return void toast.error(res.error);
            toast.success("Reopened");
            onDone();
          }}
        >
          {busy && <Loader2 className="animate-spin" aria-hidden />} Reopen
        </Button>
      </DialogContent>
    </Dialog>
  );
}
