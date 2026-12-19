"use client";

import { ArrowLeft, Briefcase, Building2, CalendarCheck2, CheckCircle2, Loader2, MapPin, Pause, Pencil, Play, Plus, Trash2, UserRound } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { createMaintJob, deleteEquipment, deleteHistory, deletePlan, markPlanDone, saveEquipment, setPlanStatus } from "@/app/(app)/aftersales/maintenance-actions";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { DateInput } from "@/components/ui/date-input";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { ticketRef } from "@/lib/aftersales";
import { addDays, dueGroup, dueLabel, nextDate, repeatLabel } from "@/lib/maintenance";
import { cn, formatDate } from "@/lib/utils";
import type { AsLookups, MaintEquipment, MaintHistory, MaintPlan } from "@/types/aftersales";
import { MaintPlanDialog } from "./maint-plan-dialog";
import { SetDateButton } from "./maint-set-date";
import { KindPill } from "./maintenance-view";

const pill = "inline-flex h-6 shrink-0 items-center gap-1 rounded-full px-2 text-xs font-semibold";

export function MaintPlanView({
  plan,
  equipment,
  history,
  openTicket,
  lookups,
  projects,
  canManage,
  meId,
  today,
  bookings,
}: {
  plan: MaintPlan;
  equipment: MaintEquipment[];
  history: MaintHistory[];
  openTicket: { number: number; status: string } | null;
  lookups: AsLookups;
  projects: { id: string; name: string }[];
  canManage: boolean;
  meId: string;
  today: string;
  /** Booked visits (Schedule — database update 0066). */
  bookings?: React.ReactNode;
}) {
  const router = useRouter();
  const { confirm, dialog } = useConfirm();
  const [editing, setEditing] = useState(false);
  const [marking, setMarking] = useState(false);
  const [item, setItem] = useState<MaintEquipment | "new" | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const customer = lookups.customers.find((c) => c.id === plan.customer_id);
  const site = lookups.sites.find((s) => s.id === plan.site_id);
  const project = projects.find((p) => p.id === plan.project_id);
  const person = lookups.people.find((p) => p.id === plan.assigned_to);
  const inUse = equipment.filter((e) => e.status === "active");
  const earliestTest = inUse.map((e) => e.next_test).filter((d): d is string => !!d).sort()[0];
  // No date yet ("Date to confirm") — an item's test date can still be due.
  const due = plan.next_due ? (earliestTest && earliestTest < plan.next_due ? earliestTest : plan.next_due) : null;
  const canMark = plan.status !== "ended" && (canManage || plan.assigned_to === meId);
  const g = dueGroup(due, today, plan.remind_days);

  async function run(key: string, fn: () => Promise<{ ok: boolean; error?: string }>, ok?: string) {
    setBusy(key);
    const res = await fn();
    setBusy(null);
    if (!res.ok) return void toast.error(res.error);
    if (ok) toast.success(ok);
    router.refresh();
  }

  return (
    <div className="grid gap-5">
      <div>
        <Link href="/aftersales/maintenance" className="inline-flex h-11 items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" aria-hidden /> Maintenance
        </Link>
        <div className="flex flex-wrap items-center gap-1.5">
          <KindPill kind={plan.kind} />
          {plan.status === "active" ? (
            <span className={cn(pill, g === "overdue" ? "bg-red-600 text-white" : g === "month" || g === "undated" ? "bg-amber-500/25 text-amber-900 dark:text-amber-300" : "bg-muted text-muted-foreground")}>{dueLabel(due, today)}</span>
          ) : (
            <span className={cn(pill, "bg-muted text-muted-foreground")}>{plan.status === "paused" ? "Paused" : "Ended"}</span>
          )}
        </div>
        <h1 className="mt-1 break-words text-2xl font-bold tracking-tight md:text-3xl">{plan.title}</h1>
      </div>

      <div className="flex flex-wrap gap-2">
        {canMark && (
          <Button onClick={() => setMarking(true)}>
            <CheckCircle2 aria-hidden /> Mark done
          </Button>
        )}
        {plan.kind !== "renewal" &&
          (openTicket ? (
            <Button variant="outline" asChild>
              <Link href={`/aftersales/tickets/${openTicket.number}`}>
                <Briefcase aria-hidden /> Open job {ticketRef(openTicket.number)}
              </Link>
            </Button>
          ) : (
            canManage &&
            plan.status === "active" && (
              <Button
                variant="outline"
                disabled={!!busy}
                onClick={async () => {
                  setBusy("job");
                  const res = await createMaintJob(plan.id);
                  setBusy(null);
                  if (!res.ok) return void toast.error(res.error);
                  toast.success(`Job ${ticketRef(res.data!.number)} created${person ? ` for ${person.name}` : ""}`);
                  router.push(`/aftersales/tickets/${res.data!.number}`);
                }}
              >
                {busy === "job" ? <Loader2 className="animate-spin" aria-hidden /> : <Briefcase aria-hidden />} Create job
              </Button>
            )
          ))}
        {canManage && (
          <>
            <Button variant="outline" onClick={() => setEditing(true)}>
              <Pencil aria-hidden /> Edit
            </Button>
            {plan.status !== "ended" && (
              <Button variant="ghost" disabled={!!busy} onClick={() => run("status", () => setPlanStatus(plan.id, plan.status === "active" ? "paused" : "active"), plan.status === "active" ? "Plan paused" : "Plan restarted")}>
                {plan.status === "active" ? <Pause aria-hidden /> : <Play aria-hidden />} {plan.status === "active" ? "Pause" : "Restart"}
              </Button>
            )}
            {plan.status === "ended" && (
              <Button variant="ghost" disabled={!!busy} onClick={() => run("status", () => setPlanStatus(plan.id, "active"), "Plan restarted")}>
                <Play aria-hidden /> Restart
              </Button>
            )}
            <Button
              variant="ghost"
              className="text-destructive"
              disabled={!!busy}
              onClick={async () => {
                if (!(await confirm("Delete this plan?", { body: "Its equipment list and history are deleted too. Jobs already created stay in Tickets." }))) return;
                const res = await deletePlan(plan.id);
                if (!res.ok) return void toast.error(res.error);
                toast.success("Plan deleted");
                router.push("/aftersales/maintenance");
              }}
            >
              <Trash2 aria-hidden /> Delete
            </Button>
          </>
        )}
      </div>

      {plan.kind !== "renewal" && plan.status !== "ended" && bookings}

      <section className="grid gap-2 rounded-xl border bg-card p-4 text-sm sm:grid-cols-2">
        <Detail icon={Building2} label="Customer">
          {customer ? <Link href={`/aftersales/customers/${customer.id}`} className="font-medium text-primary hover:underline">{customer.name}</Link> : "—"}
        </Detail>
        <Detail icon={MapPin} label="Site">
          {site ? `${site.name}${site.address ? ` · ${site.address}` : ""}` : "—"}
        </Detail>
        <Detail icon={CalendarCheck2} label={plan.kind === "renewal" ? "Renewal date" : "Next due"}>
          {plan.next_due ? <span className="font-medium">{formatDate(plan.next_due)}</span> : <span className="font-medium text-amber-800 dark:text-amber-300">Date to confirm</span>} · {repeatLabel(plan.every_unit, plan.every_count)}
          {!plan.next_due && <span className="block text-xs text-muted-foreground">Waiting for the client. No reminders or jobs until a date is set.</span>}
          {!plan.next_due && canManage && plan.status === "active" && <SetDateButton planId={plan.id} title={plan.title} today={today} className="mt-2" />}
          {earliestTest && plan.next_due && earliestTest < plan.next_due && <span className="block text-xs text-amber-700 dark:text-amber-300">An item&apos;s test is due earlier: {formatDate(earliestTest)}</span>}
        </Detail>
        <Detail icon={UserRound} label={plan.kind === "renewal" ? "Looked after by" : "Technician"}>
          {person?.name ?? "Not given to anyone"}
        </Detail>
        <Detail label="Reminder">{!plan.next_due ? `${plan.remind_days ? `${plan.remind_days} days before` : "On the day"} — once there's a date` : plan.remind_days ? `${plan.remind_days} days before (from ${formatDate(addDays(plan.next_due, -plan.remind_days))})` : "On the day"}</Detail>
        {plan.kind !== "renewal" && (
          <Detail label="Job">{plan.auto_job ? "Made by itself on the first reminder day" : "A manager taps Create job"} · signing the visit marks it done</Detail>
        )}
        <Detail label="Last done">{plan.last_done ? formatDate(plan.last_done) : "Not yet"}</Detail>
        {project && (
          <Detail label="Project">
            <Link href={`/projects/${project.id}/board`} className="text-primary hover:underline">
              {project.name}
            </Link>
          </Detail>
        )}
        {plan.kind === "renewal" && (
          <>
            <Detail label="Supplier">{plan.supplier ?? "—"}</Detail>
            <Detail label="Licence / contract no.">{plan.reference ?? "—"}</Detail>
            {plan.notice_days != null && (
              <Detail label="Notice to cancel">
                {plan.notice_days} days{plan.next_due ? ` — by ${formatDate(addDays(plan.next_due, -plan.notice_days))}` : ""}
              </Detail>
            )}
          </>
        )}
        {plan.notes && (
          <div className="sm:col-span-2">
            <p className="text-xs font-medium text-muted-foreground">Notes</p>
            <p className="whitespace-pre-wrap break-words">{plan.notes}</p>
          </div>
        )}
      </section>

      {plan.kind !== "renewal" && (
        <section aria-labelledby="equip-h" className="grid gap-2">
          <div className="flex items-center justify-between gap-2">
            <h2 id="equip-h" className="text-lg font-semibold">
              Equipment {inUse.length > 0 && <span className="text-sm font-normal text-muted-foreground">({inUse.length} in use)</span>}
            </h2>
            {canManage && (
              <Button variant="outline" size="sm" onClick={() => setItem("new")}>
                <Plus aria-hidden /> Add item
              </Button>
            )}
          </div>
          {equipment.length ? (
            <ul className="grid gap-2">
              {equipment.map((e) => (
                <li key={e.id} className={cn("flex items-start gap-3 rounded-xl border bg-card p-3", e.status !== "active" && "opacity-60")}>
                  <div className="min-w-0 flex-1 text-sm">
                    <p className="break-words font-medium">
                      {e.kind}
                      {e.size ? ` · ${e.size}` : ""}
                      {e.status !== "active" && <span className={cn(pill, "ml-2 bg-muted text-muted-foreground")}>{e.status === "replaced" ? "Replaced" : "Removed"}</span>}
                    </p>
                    <p className="break-words text-muted-foreground">
                      {[e.location, e.serial && `S/N ${e.serial}`, e.manufactured && `Made ${formatDate(e.manufactured)}`].filter(Boolean).join(" · ") || "—"}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Last service: {e.last_service ? formatDate(e.last_service) : "—"}
                      {e.next_test && (
                        <span className={cn(e.status === "active" && e.next_test < today && "font-semibold text-red-600")}> · Test / refill due {formatDate(e.next_test)}</span>
                      )}
                    </p>
                    {e.notes && <p className="mt-1 whitespace-pre-wrap break-words text-xs">{e.notes}</p>}
                  </div>
                  {canManage && (
                    <Button variant="ghost" size="icon" onClick={() => setItem(e)} aria-label={`Edit ${e.kind}`}>
                      <Pencil aria-hidden />
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="rounded-xl border border-dashed p-3 text-sm text-muted-foreground">
              {plan.kind === "equipment" ? "Add each unit (e.g. each fire extinguisher) so you can tick what was serviced." : "No equipment listed — optional for service visits."}
            </p>
          )}
        </section>
      )}

      <section aria-labelledby="hist-h" className="grid gap-2">
        <h2 id="hist-h" className="text-lg font-semibold">
          History
        </h2>
        {history.length ? (
          <ol className="grid gap-2">
            {history.map((h) => (
              <li key={h.id} className="flex items-start gap-3 rounded-xl border bg-card p-3 text-sm">
                <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="font-medium">
                    {formatDate(h.done_on)}
                    <span className="font-normal text-muted-foreground"> · {h.done_by_name ?? "Someone"}</span>
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {h.due_was && `Was due ${formatDate(h.due_was)}`}
                    {h.equipment_count > 0 && ` · ${h.equipment_count} item${h.equipment_count === 1 ? "" : "s"} serviced`}
                    {h.ticket_number && (
                      <>
                        {" · "}
                        <Link href={`/aftersales/tickets/${h.ticket_number}`} className="text-primary hover:underline">
                          Job {ticketRef(h.ticket_number)}
                        </Link>
                      </>
                    )}
                  </p>
                  {h.notes && <p className="mt-1 whitespace-pre-wrap break-words">{h.notes}</p>}
                </div>
                {canManage && (
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Delete this line"
                    onClick={async () => {
                      if (!(await confirm("Delete this history line?", { body: "Only the line is removed — the plan's next date stays as it is (change it with Edit)." }))) return;
                      run("hist", () => deleteHistory(h.id, plan.id), "Line deleted");
                    }}
                  >
                    <Trash2 aria-hidden />
                  </Button>
                )}
              </li>
            ))}
          </ol>
        ) : (
          <p className="rounded-xl border border-dashed p-3 text-sm text-muted-foreground">Nothing done yet. Tap Mark done after each service{plan.kind === "renewal" ? " or renewal" : ""}.</p>
        )}
      </section>

      {editing && <MaintPlanDialog lookups={lookups} projects={projects} plan={plan} today={today} onClose={() => setEditing(false)} />}
      {marking && <MarkDoneDialog plan={plan} equipment={inUse} openTicket={openTicket} today={today} onClose={() => setMarking(false)} />}
      {item && <EquipmentDialog planId={plan.id} item={item === "new" ? null : item} onClose={() => setItem(null)} onDelete={(e) => confirm(`Delete ${e.kind}?`, { body: "If it was swapped or taken away, choose Replaced or Removed instead to keep its record." })} />}
      {dialog}
    </div>
  );
}

function Detail({ icon: Icon, label, children }: { icon?: React.ComponentType<{ className?: string }>; label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
        {Icon && <Icon className="size-3.5" aria-hidden />} {label}
      </p>
      <div className="break-words">{children}</div>
    </div>
  );
}

function MarkDoneDialog({ plan, equipment, openTicket, today, onClose }: { plan: MaintPlan; equipment: MaintEquipment[]; openTicket: { number: number } | null; today: string; onClose: () => void }) {
  const router = useRouter();
  const [doneOn, setDoneOn] = useState(today);
  const [notes, setNotes] = useState("");
  const [ticked, setTicked] = useState<string[]>(equipment.map((e) => e.id));
  const [busy, setBusy] = useState(false);
  // What the next date will be (the database works it out the same way).
  let next = nextDate(plan.kind === "renewal" ? (plan.next_due ?? doneOn) : doneOn, plan.every_unit, plan.every_count);
  while (plan.kind === "renewal" && next && next <= doneOn) next = nextDate(next, plan.every_unit, plan.every_count);

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent title={plan.kind === "renewal" ? "Mark renewed" : "Mark done"} description={plan.title} className="max-w-lg">
        <form
          className="grid gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            const res = await markPlanDone({ plan_id: plan.id, done_on: doneOn, notes: notes || null, equipment: equipment.length ? ticked : null });
            setBusy(false);
            if (!res.ok) return void toast.error(res.error);
            toast.success(res.data?.next ? `Done — next one ${formatDate(res.data.next)}` : "Done — this plan has ended");
            onClose();
            router.refresh();
          }}
        >
          <label className="grid gap-1 text-sm font-medium">
            {plan.kind === "renewal" ? "Renewed on" : "Done on"}
            <DateInput value={doneOn} onChange={(e) => setDoneOn(e.target.value)} max={today} required aria-label="Date done" />
          </label>
          {equipment.length > 0 && (
            <fieldset className="grid gap-1">
              <legend className="mb-1 flex w-full items-center justify-between text-sm font-medium">
                Serviced
                <button type="button" className="h-9 text-xs text-primary" onClick={() => setTicked(ticked.length === equipment.length ? [] : equipment.map((x) => x.id))}>
                  {ticked.length === equipment.length ? "Untick all" : "Tick all"}
                </button>
              </legend>
              <div className="grid max-h-56 gap-1 overflow-y-auto rounded-xl border p-1">
                {equipment.map((x) => (
                  <label key={x.id} className="flex min-h-11 items-center gap-3 rounded-lg px-2 hover:bg-accent">
                    <input type="checkbox" className="size-5 accent-primary" checked={ticked.includes(x.id)} onChange={(e) => setTicked(e.target.checked ? [...ticked, x.id] : ticked.filter((i) => i !== x.id))} />
                    <span className="min-w-0 flex-1 truncate text-sm">
                      {x.kind}
                      {x.size ? ` · ${x.size}` : ""}
                      {x.location ? <span className="text-muted-foreground"> — {x.location}</span> : null}
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          <label className="grid gap-1 text-sm font-medium">
            Notes (optional)
            <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} maxLength={4000} placeholder="e.g. All units serviced, 1 replaced in kitchen" />
          </label>
          <p className="rounded-lg bg-muted p-2 text-sm">
            {next ? (
              <>
                Next one: <strong>{formatDate(next)}</strong> ({repeatLabel(plan.every_unit, plan.every_count).toLowerCase()}
                {plan.kind === "renewal" ? " from the renewal date" : " from the day done"}).
              </>
            ) : (
              "This plan happens once — it will end."
            )}
            {openTicket && ` Job ${ticketRef(openTicket.number)} is linked to this line.`}
          </p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || !doneOn}>
              {busy ? <Loader2 className="animate-spin" aria-hidden /> : <CheckCircle2 aria-hidden />} Mark done
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function EquipmentDialog({ planId, item, onClose, onDelete }: { planId: string; item: MaintEquipment | null; onClose: () => void; onDelete: (e: MaintEquipment) => Promise<boolean> }) {
  const router = useRouter();
  const [f, setF] = useState({
    kind: item?.kind ?? "",
    location: item?.location ?? "",
    size: item?.size ?? "",
    serial: item?.serial ?? "",
    manufactured: item?.manufactured ?? "",
    last_service: item?.last_service ?? "",
    next_test: item?.next_test ?? "",
    status: item?.status ?? ("active" as MaintEquipment["status"]),
    notes: item?.notes ?? "",
  });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent title={item ? "Edit item" : "Add item"} className="max-w-lg">
        <form
          className="grid gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            const res = await saveEquipment(item?.id ?? null, { plan_id: planId, ...f });
            setBusy(false);
            if (!res.ok) return void toast.error(res.error);
            toast.success(item ? "Item saved" : "Item added");
            onClose();
            router.refresh();
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid min-w-0 gap-1 text-sm font-medium">
              What is it
              <Input value={f.kind} onChange={set("kind")} maxLength={120} required placeholder="e.g. CO2 extinguisher" list="maint-kinds" />
              <datalist id="maint-kinds">
                {["CO2 extinguisher", "Foam extinguisher", "Powder extinguisher", "Water extinguisher", "Fire blanket", "Split AC unit", "VRF outdoor unit", "Fire alarm panel", "Emergency light", "UPS", "PBX"].map((k) => (
                  <option key={k} value={k} />
                ))}
              </datalist>
            </label>
            <label className="grid min-w-0 gap-1 text-sm font-medium">
              Size / model
              <Input value={f.size} onChange={set("size")} maxLength={60} placeholder="e.g. 2 kg, 6 L" />
            </label>
            <label className="grid min-w-0 gap-1 text-sm font-medium">
              Location
              <Input value={f.location} onChange={set("location")} maxLength={160} placeholder="e.g. Reception, Level 2 corridor" />
            </label>
            <label className="grid min-w-0 gap-1 text-sm font-medium">
              Serial no.
              <Input value={f.serial} onChange={set("serial")} maxLength={80} />
            </label>
            <label className="grid min-w-0 gap-1 text-sm font-medium">
              Made / installed
              <DateInput value={f.manufactured} onChange={set("manufactured")} aria-label="Made or installed" />
            </label>
            <label className="grid min-w-0 gap-1 text-sm font-medium">
              Last service
              <DateInput value={f.last_service} onChange={set("last_service")} aria-label="Last service" />
            </label>
            <label className="grid min-w-0 gap-1 text-sm font-medium">
              Test / refill due (optional)
              <DateInput value={f.next_test} onChange={set("next_test")} aria-label="Test or refill due" />
            </label>
            <label className="grid min-w-0 gap-1 text-sm font-medium">
              Status
              <NativeSelect value={f.status} onChange={set("status")}>
                <option value="active">In use</option>
                <option value="replaced">Replaced</option>
                <option value="removed">Removed</option>
              </NativeSelect>
            </label>
          </div>
          <label className="grid gap-1 text-sm font-medium">
            Notes (optional)
            <Textarea value={f.notes} onChange={set("notes")} rows={2} maxLength={1000} />
          </label>
          <div className="flex flex-wrap justify-between gap-2">
            {item ? (
              <Button
                type="button"
                variant="ghost"
                className="text-destructive"
                disabled={busy}
                onClick={async () => {
                  if (!(await onDelete(item))) return;
                  setBusy(true);
                  const res = await deleteEquipment(item.id, planId);
                  setBusy(false);
                  if (!res.ok) return void toast.error(res.error);
                  onClose();
                  router.refresh();
                }}
              >
                <Trash2 aria-hidden /> Delete
              </Button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy || !f.kind.trim()}>
                {busy && <Loader2 className="animate-spin" aria-hidden />} Save
              </Button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

