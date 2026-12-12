"use client";

import { CalendarX2, Check, FileText, Loader2, Paperclip, Pencil, Plus, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { attachCertificate, cancelLeave, cancelLeaveDays, certificateLink, certificateUpload, changeLeave, decideLeave, requestLeave } from "@/app/(app)/attendance/actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useConfirm } from "@/components/ui/confirm";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import type { TaLeaveType } from "@/lib/data/attendance";
import {
  canCancelOwn,
  datesLabel,
  hoursAndDays,
  hoursPerDay,
  leaveDays,
  STATUS_LABEL,
  UNIT_LABEL,
  type LeaveBalance,
  type LeaveRequest,
  type LeaveUnit,
} from "@/lib/leave";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

type Person = { id: string; name: string; daily_hours: number; work_days: number[] };
const dayFmt = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const dayLabel = (d: string) => dayFmt.format(new Date(`${d}T12:00:00Z`));

function StatusChip({ status }: { status: LeaveRequest["status"] }) {
  const tone =
    status === "approved"
      ? "bg-success/15 text-success"
      : status === "partly_approved"
        ? "bg-success/10 text-success"
        : status === "pending"
          ? "bg-warning/20 text-amber-800 dark:text-amber-200"
          : "bg-muted text-muted-foreground";
  return <span className={cn("inline-flex rounded-full px-2 py-0.5 text-xs font-medium", tone)}>{STATUS_LABEL[status]}</span>;
}

export function BalanceCard({ balance, title = "Your annual leave" }: { balance: LeaveBalance; title?: string }) {
  const d = balance.daily_hours || 8;
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">
          {title} · {balance.year}
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3">
        <p>
          <span className="text-3xl font-bold tabular-nums">{Math.round(balance.remaining * 100) / 100} h</span>{" "}
          <span className="text-muted-foreground">left · {Math.round((balance.remaining / d) * 10) / 10} days</span>
        </p>
        <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
          {[
            ["Allowance", balance.allowance + balance.adjustments, balance.adjustments ? `incl. ${balance.adjustments > 0 ? "+" : ""}${balance.adjustments} h adjusted` : null],
            ["Taken", balance.taken, null],
            ["Booked", balance.booked, "approved, still to come"],
            ["Waiting", balance.pending, "for approval"],
          ].map(([k, v, hint]) => (
            <div key={k as string} className="rounded-lg bg-muted/60 p-2">
              <dt className="text-xs text-muted-foreground">{k}</dt>
              <dd className="font-semibold tabular-nums">{Math.round(Number(v) * 100) / 100} h</dd>
              {hint && <dd className="text-[11px] leading-tight text-muted-foreground">{hint}</dd>}
            </div>
          ))}
        </dl>
      </CardContent>
    </Card>
  );
}

/** One request: dates, days, status; cancel and certificate; approval for managers. */
function RequestCard({
  r,
  type,
  name,
  today,
  canCancel,
  review = false,
  highlight = false,
  changeTypes,
}: {
  r: LeaveRequest;
  type?: TaLeaveType;
  name?: string;
  today: string;
  canCancel: boolean;
  review?: boolean;
  highlight?: boolean;
  /** Managers: the leave types, to change this request (database update 0058). */
  changeTypes?: TaLeaveType[];
}) {
  const router = useRouter();
  const [chosen, setChosen] = useState<string[]>(r.days.filter((d) => d.status === "pending").map((d) => d.day));
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<null | "approve" | "reject" | "cancel" | "file">(null);
  const [changing, setChanging] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const ref = useRef<HTMLLIElement>(null);
  const { confirm: ask, dialog } = useConfirm();
  const active = r.days.filter((d) => d.status !== "cancelled" && d.status !== "rejected");
  const hours = (r.status === "pending" ? r.days : active).reduce((n, d) => n + d.hours, 0);

  useEffect(() => {
    if (highlight) ref.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [highlight]);

  const decide = async (approve: string[]) => {
    setBusy(approve.length ? "approve" : "reject");
    const res = await decideLeave({ request_id: r.id, approve, note: note || null });
    setBusy(null);
    if (!res.ok) return void toast.error(res.error);
    toast.success(res.data!.status === "rejected" ? "Not approved — they've been told" : "Approved — they've been told");
    router.refresh();
  };

  return (
    <li ref={ref} className={cn("rounded-xl border bg-card p-4", highlight && "ring-2 ring-primary")}>
      {dialog}
      <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
        <span className="mt-1.5 size-3 shrink-0 rounded-full" style={{ background: type?.color ?? "#64748b" }} aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="font-semibold">
            {name ? `${name} · ` : ""}
            {type?.name ?? "Leave"}
          </p>
          <p className="text-sm">
            {datesLabel(r.start_date, r.end_date)}
            {r.unit !== "day" && ` · ${UNIT_LABEL[r.unit].toLowerCase()}`} · {hours} h
          </p>
          {r.note && <p className="mt-1 text-sm text-muted-foreground">“{r.note}”</p>}
          {r.decision_note && <p className="mt-1 text-sm text-muted-foreground">Manager: “{r.decision_note}”</p>}
        </div>
        <StatusChip status={r.status} />
      </div>

      {r.status !== "pending" && r.days.some((d) => d.status === "rejected") && (
        <p className="mt-2 text-xs text-muted-foreground">
          Approved: {r.days.filter((d) => d.status === "approved").map((d) => dayLabel(d.day)).join(", ") || "none"}
        </p>
      )}

      {review && r.status === "pending" && (
        <div className="mt-3 grid gap-3 border-t pt-3">
          <fieldset>
            <legend className="mb-1 text-sm font-medium">Days to approve</legend>
            <div className="flex flex-wrap gap-2">
              {r.days.map((d) => {
                const on = chosen.includes(d.day);
                return (
                  <button
                    key={d.day}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setChosen((c) => (on ? c.filter((x) => x !== d.day) : [...c, d.day]))}
                    className={cn("inline-flex h-11 items-center gap-1.5 rounded-lg border px-3 text-sm", on ? "border-success bg-success/10 font-medium" : "bg-card text-muted-foreground line-through")}
                  >
                    {on ? <Check className="size-4 text-success" aria-hidden /> : <X className="size-4" aria-hidden />} {dayLabel(d.day)}
                  </button>
                );
              })}
            </div>
          </fieldset>
          <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} placeholder="Comment for them (optional)" aria-label="Comment" />
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => decide(chosen)} disabled={!!busy || !chosen.length}>
              {busy === "approve" ? <Loader2 className="animate-spin" aria-hidden /> : <Check aria-hidden />}
              {chosen.length === r.days.length ? "Approve" : `Approve ${chosen.length} of ${r.days.length} days`}
            </Button>
            <Button variant="outline" className="text-destructive" onClick={() => decide([])} disabled={!!busy}>
              {busy === "reject" ? <Loader2 className="animate-spin" aria-hidden /> : <X aria-hidden />} Don&apos;t approve
            </Button>
          </div>
        </div>
      )}

      <div className="mt-2 flex flex-wrap items-center gap-2">
        {r.certificate_path ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={async () => {
              const res = await certificateLink(r.id);
              if (!res.ok) return void toast.error(res.error);
              window.open(res.data!.url, "_blank", "noopener");
            }}
          >
            <FileText aria-hidden /> {r.certificate_name ?? "Certificate"}
          </Button>
        ) : (
          type?.needs_certificate &&
          r.status !== "cancelled" &&
          r.status !== "rejected" && <span className="text-xs font-medium text-amber-700 dark:text-amber-300">Certificate needed</span>
        )}
        {r.status !== "cancelled" && r.status !== "rejected" && (
          <>
            <input
              ref={fileRef}
              type="file"
              accept="application/pdf,image/*"
              className="hidden"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                setBusy("file");
                const mime = file.type === "image/jpg" ? "image/jpeg" : file.type;
                const ticket = await certificateUpload({ request_id: r.id, file_name: file.name, mime_type: mime, size: file.size });
                if (!ticket.ok) {
                  setBusy(null);
                  return void toast.error(ticket.error);
                }
                const { error } = await createClient().storage.from("leave-files").uploadToSignedUrl(ticket.data!.path, ticket.data!.token, file, { contentType: mime });
                if (error) {
                  setBusy(null);
                  return void toast.error("Upload failed — try again.");
                }
                const res = await attachCertificate(r.id, ticket.data!.path, file.name);
                setBusy(null);
                if (!res.ok) return void toast.error(res.error);
                toast.success("Certificate added");
                router.refresh();
              }}
            />
            <Button variant="ghost" size="sm" disabled={busy === "file"} onClick={() => fileRef.current?.click()}>
              {busy === "file" ? <Loader2 className="animate-spin" aria-hidden /> : <Paperclip aria-hidden />} {r.certificate_path ? "Replace certificate" : "Add certificate"}
            </Button>
          </>
        )}
        {changeTypes && (r.status === "pending" || r.status === "approved" || r.status === "partly_approved") && (
          <Button variant="ghost" size="sm" className="ml-auto" disabled={!!busy} onClick={() => setChanging(true)}>
            <Pencil aria-hidden /> Change
          </Button>
        )}
        {canCancel && (r.status === "pending" || r.status === "approved" || r.status === "partly_approved") && (
          <Button
            variant="ghost"
            size="sm"
            className={cn("text-destructive", !changeTypes && "ml-auto")}
            disabled={!!busy}
            onClick={async () => {
              if (!(await ask(`Cancel this ${type?.name.toLowerCase() ?? "leave"}?`, { body: datesLabel(r.start_date, r.end_date), confirmLabel: "Cancel leave", cancelLabel: "Keep it" }))) return;
              setBusy("cancel");
              const res = await cancelLeave(r.id);
              setBusy(null);
              if (!res.ok) return void toast.error(res.error);
              toast.success("Cancelled");
              router.refresh();
            }}
          >
            {busy === "cancel" && <Loader2 className="animate-spin" aria-hidden />} Cancel leave
          </Button>
        )}
      </div>
      {!review && r.status === "pending" && r.start_date < today && <p className="mt-1 text-xs text-muted-foreground">Still waiting for a manager.</p>}
      {changing && changeTypes && <ChangeLeaveDialog r={r} name={name} types={changeTypes} onClose={() => setChanging(false)} />}
    </li>
  );
}

/** Managers: cancel some days of a request, or change its type, dates or how much. */
function ChangeLeaveDialog({ r, name, types, onClose }: { r: LeaveRequest; name?: string; types: TaLeaveType[]; onClose: () => void }) {
  const router = useRouter();
  const active = r.days.filter((d) => d.status === "approved" || d.status === "pending");
  const [mode, setMode] = useState<"days" | "change">(active.length > 1 ? "days" : "change");
  const [drop, setDrop] = useState<string[]>([]);
  const [typeId, setTypeId] = useState(r.type_id);
  const [unit, setUnit] = useState<LeaveUnit>(r.unit);
  const [from, setFrom] = useState(active[0]?.day ?? r.start_date);
  const [to, setTo] = useState(active[active.length - 1]?.day ?? r.end_date);
  const [hours, setHours] = useState(r.unit === "hours" ? String(active[0]?.hours ?? "") : "");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const choices = types.filter((t) => t.active || t.id === r.type_id);
  const tell = name ? `${name.split(" ")[0]} is told.` : "";

  const done = (status: string, what: string) => {
    toast.success(status === "cancelled" ? "Leave cancelled" : what);
    onClose();
    router.refresh();
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent title={name ? `Change ${name}'s leave` : "Change leave"} description={`${datesLabel(r.start_date, r.end_date)} · ${STATUS_LABEL[r.status]}. ${tell}`}>
        <div className="grid gap-4">
          <div className="grid grid-cols-2 rounded-lg border p-0.5" role="group" aria-label="What to change">
            {(
              [
                ["days", "Cancel some days"],
                ["change", "Change dates or type"],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                aria-pressed={mode === k}
                onClick={() => setMode(k)}
                className={cn("h-10 rounded-md px-2 text-sm font-medium", mode === k ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-accent")}
              >
                {label}
              </button>
            ))}
          </div>

          {mode === "days" ? (
            <fieldset>
              <legend className="mb-1 text-sm font-medium">Tap the days to cancel</legend>
              <div className="flex flex-wrap gap-2">
                {active.map((d) => {
                  const off = drop.includes(d.day);
                  return (
                    <button
                      key={d.day}
                      type="button"
                      aria-pressed={off}
                      onClick={() => setDrop((c) => (off ? c.filter((x) => x !== d.day) : [...c, d.day]))}
                      className={cn("inline-flex h-11 items-center gap-1.5 rounded-lg border px-3 text-sm", off ? "border-destructive bg-destructive/10 text-destructive line-through" : "border-success bg-success/10 font-medium")}
                    >
                      {off ? <X className="size-4" aria-hidden /> : <Check className="size-4 text-success" aria-hidden />} {dayLabel(d.day)}
                    </button>
                  );
                })}
              </div>
              {drop.length > 0 && drop.length === active.length && <p className="mt-2 text-xs text-destructive">All days — the whole leave is cancelled.</p>}
            </fieldset>
          ) : (
            <div className="grid gap-3">
              <FormField id="ch-type" label="Type of leave">
                <NativeSelect value={typeId} onChange={(e) => setTypeId(e.target.value)}>
                  {choices.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </NativeSelect>
              </FormField>
              <FormField id="ch-unit" label="How much">
                <NativeSelect value={unit} onChange={(e) => setUnit(e.target.value as LeaveUnit)}>
                  {(Object.keys(UNIT_LABEL) as LeaveUnit[]).map((u) => (
                    <option key={u} value={u}>
                      {UNIT_LABEL[u]}
                    </option>
                  ))}
                </NativeSelect>
              </FormField>
              <div className="grid grid-cols-2 gap-3">
                <FormField id="ch-from" label={unit === "day" ? "From" : "Date"}>
                  <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} required />
                </FormField>
                {unit === "day" ? (
                  <FormField id="ch-to" label="To (including)">
                    <Input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
                  </FormField>
                ) : unit === "hours" ? (
                  <FormField id="ch-hours" label="Hours">
                    <Input value={hours} onChange={(e) => setHours(e.target.value)} inputMode="decimal" placeholder="e.g. 2" required />
                  </FormField>
                ) : null}
              </div>
              <p className="text-xs text-muted-foreground">Weekends and public holidays are skipped. {r.status === "pending" ? "It stays waiting for approval." : "It stays approved."}</p>
            </div>
          )}

          <FormField id="ch-reason" label="Reason (optional — they see it)">
            <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder={mode === "days" ? "e.g. Came back early" : "e.g. Was sick, not on holiday"} />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
              Close
            </Button>
            {mode === "days" ? (
              <Button
                variant="destructive"
                disabled={busy || !drop.length}
                onClick={async () => {
                  setBusy(true);
                  const res = await cancelLeaveDays({ request_id: r.id, days: drop, reason: reason || null });
                  setBusy(false);
                  if (!res.ok) return void toast.error(res.error);
                  done(res.data!.status, `${drop.length} ${drop.length === 1 ? "day" : "days"} cancelled`);
                }}
              >
                {busy ? <Loader2 className="animate-spin" aria-hidden /> : <CalendarX2 aria-hidden />} Cancel {drop.length || ""} {drop.length === 1 ? "day" : "days"}
              </Button>
            ) : (
              <Button
                disabled={busy || !from || !typeId}
                onClick={async () => {
                  setBusy(true);
                  const end = unit === "day" ? to || from : from;
                  const res = await changeLeave({ request_id: r.id, type_id: typeId, from, to: end, unit, hours: unit === "hours" ? Number(hours.replace(",", ".")) : null, reason: reason || null });
                  setBusy(false);
                  if (!res.ok) return void toast.error(res.error);
                  done(res.data!.status, "Leave changed");
                }}
              >
                {busy ? <Loader2 className="animate-spin" aria-hidden /> : <Check aria-hidden />} Save changes
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Apply for leave (managers can choose the person). */
function ApplyDialog({
  me,
  people,
  types,
  holidays,
  balances,
  onClose,
  canApprove = false,
  isAdmin = false,
  presetWho,
}: {
  me: Person;
  people: Person[] | null;
  types: TaLeaveType[];
  holidays: { day: string; name: string }[];
  balances: Record<string, LeaveBalance | null>;
  onClose: () => void;
  /** Managers: "Approve now" when adding leave for someone (database update 0058). */
  canApprove?: boolean;
  isAdmin?: boolean;
  presetWho?: string;
}) {
  const router = useRouter();
  const [who, setWho] = useState(presetWho ?? me.id);
  const [approveNow, setApproveNow] = useState(true);
  const [typeId, setTypeId] = useState(types[0]?.id ?? "");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [unit, setUnit] = useState<LeaveUnit>("day");
  const [hours, setHours] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const person = (people ?? []).find((p) => p.id === who) ?? me;
  const type = types.find((t) => t.id === typeId);
  const holidaySet = useMemo(() => new Set(holidays.map((h) => h.day)), [holidays]);
  const end = unit === "day" ? to || from : from;
  const days = from ? leaveDays(from, end, person.work_days, holidaySet) : [];
  const per = hoursPerDay(unit, person.daily_hours, Number(hours.replace(",", ".")) || 0);
  const total = days.length * per;
  const skippedHolidays = from ? holidays.filter((h) => h.day >= from && h.day <= end) : [];
  const balance = balances[who] ?? null;
  const forOther = who !== me.id;
  const showApprove = canApprove && (forOther || isAdmin);
  const approving = showApprove && approveNow;

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={forOther ? `Add leave for ${person.name}` : "Apply for leave"}
        description={`Weekends and Malta public holidays are skipped.${approving ? "" : " A manager approves it."}`}
      >
        <form
          className="grid gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            const res = await requestLeave({
              user_id: who,
              type_id: typeId,
              from,
              to: end,
              unit,
              hours: unit === "hours" ? Number(hours.replace(",", ".")) : null,
              note: note || null,
              approve: approving,
            });
            setBusy(false);
            if (!res.ok) return void toast.error(res.error);
            toast.success(
              approving
                ? `Added and approved${forOther ? ` — ${person.name.split(" ")[0]} has been told` : ""}`
                : type?.needs_certificate
                  ? "Sent for approval — add the certificate when you have it"
                  : "Sent for approval",
            );
            onClose();
            router.refresh();
          }}
        >
          {people && people.length > 1 && !presetWho && (
            <FormField id="lv-who" label="For">
              <NativeSelect value={who} onChange={(e) => setWho(e.target.value)}>
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.id === me.id ? `${p.name} (me)` : p.name}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
          )}
          <FormField id="lv-type" label="Type of leave">
            <NativeSelect value={typeId} onChange={(e) => setTypeId(e.target.value)} required>
              {types.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <FormField id="lv-unit" label="How much">
            <NativeSelect value={unit} onChange={(e) => setUnit(e.target.value as LeaveUnit)}>
              {(Object.keys(UNIT_LABEL) as LeaveUnit[]).map((u) => (
                <option key={u} value={u}>
                  {UNIT_LABEL[u]}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <div className="grid grid-cols-2 gap-3">
            <FormField id="lv-from" label={unit === "day" ? "From" : "Date"}>
              <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} required />
            </FormField>
            {unit === "day" ? (
              <FormField id="lv-to" label="To (including)">
                <Input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
              </FormField>
            ) : unit === "hours" ? (
              <FormField id="lv-hours" label="Hours">
                <Input value={hours} onChange={(e) => setHours(e.target.value)} inputMode="decimal" placeholder="e.g. 2" required />
              </FormField>
            ) : null}
          </div>
          <FormField id="lv-note" label="Note (optional)">
            <Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} className="min-h-16" />
          </FormField>

          {from && (
            <div className={cn("rounded-lg px-3 py-2 text-sm", days.length ? "bg-muted" : "bg-destructive/10 text-destructive")}>
              {days.length ? (
                <>
                  <b>
                    {days.length} working {days.length === 1 ? "day" : "days"} · {Math.round(total * 100) / 100} h
                  </b>
                  {skippedHolidays.length > 0 && <span className="block text-xs">Public holiday skipped: {skippedHolidays.map((h) => `${dayLabel(h.day)} (${h.name})`).join(", ")}</span>}
                  {type?.deducts_annual && balance && (
                    <span className="block text-xs">
                      Annual leave left after this: {hoursAndDays(balance.remaining - balance.pending - total, person.daily_hours)}
                      {balance.remaining - balance.pending - total < 0 && <b className="text-destructive"> — more than is left</b>}
                    </span>
                  )}
                  {type?.needs_certificate && <span className="block text-xs">A certificate is needed — you can add it afterwards.</span>}
                </>
              ) : (
                "No working days in those dates (weekends and public holidays are skipped)."
              )}
            </div>
          )}
          {showApprove && (
            <label className="flex min-h-11 items-center gap-3 rounded-lg border p-3 text-sm">
              <input type="checkbox" className="size-5 accent-primary" checked={approveNow} onChange={(e) => setApproveNow(e.target.checked)} />
              <span>
                <span className="block font-medium">Approve now</span>
                <span className="block text-xs text-muted-foreground">{forOther ? `It's approved straight away and ${person.name.split(" ")[0]} is told.` : "It's approved straight away."}</span>
              </span>
            </label>
          )}
          <Button type="submit" disabled={busy || !days.length || !typeId}>
            {busy && <Loader2 className="animate-spin" aria-hidden />} {approving ? "Add and approve" : forOther ? "Add — waiting for approval" : "Send for approval"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function LeaveView({
  me,
  isManager,
  today,
  balance,
  balances,
  mine,
  pending,
  others,
  types,
  holidays,
  people,
  names,
  reviewId,
  isAdmin = false,
}: {
  me: Person;
  isManager: boolean;
  isAdmin?: boolean;
  today: string;
  balance: LeaveBalance | null;
  /** Balances by person (for the "left after this" line when applying for someone). */
  balances: Record<string, LeaveBalance | null>;
  mine: LeaveRequest[];
  pending: LeaveRequest[];
  others: LeaveRequest[];
  types: TaLeaveType[];
  holidays: { day: string; name: string }[];
  people: Person[] | null;
  names: Record<string, string>;
  reviewId: string | null;
}) {
  const [applying, setApplying] = useState(false);
  const typeById = new Map(types.map((t) => [t.id, t]));
  const activeTypes = types.filter((t) => t.active);
  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="sr-only">Leave</h2>
        <Button onClick={() => setApplying(true)} disabled={!activeTypes.length}>
          <Plus aria-hidden /> Apply for leave
        </Button>
      </div>
      {balance && <BalanceCard balance={balance} />}

      {isManager && (
        <section>
          <h2 className="mb-2 text-lg font-semibold">Waiting for approval ({pending.length})</h2>
          {pending.length ? (
            <ul className="grid gap-3">
              {pending.map((r) => (
                <RequestCard key={r.id} r={r} type={typeById.get(r.type_id)} name={names[r.user_id] ?? "Someone"} today={today} canCancel review highlight={r.id === reviewId} changeTypes={isManager ? types : undefined} />
              ))}
            </ul>
          ) : (
            <p className="rounded-xl border border-dashed p-6 text-center text-muted-foreground">Nothing to approve. 👍</p>
          )}
        </section>
      )}

      <section>
        <h2 className="mb-2 text-lg font-semibold">Your leave</h2>
        {mine.length ? (
          <ul className="grid gap-3">
            {mine.map((r) => (
              <RequestCard key={r.id} r={r} type={typeById.get(r.type_id)} today={today} canCancel={isManager || canCancelOwn(r, today)} highlight={!isManager && r.id === reviewId} changeTypes={isManager ? types : undefined} />
            ))}
          </ul>
        ) : (
          <p className="rounded-xl border border-dashed p-6 text-center text-muted-foreground">No leave yet. Tap Apply for leave.</p>
        )}
      </section>

      {others.length > 0 && (
        <section>
          <h2 className="mb-2 text-lg font-semibold">Everyone&apos;s leave</h2>
          <ul className="grid gap-3">
            {others.map((r) => (
              <RequestCard key={r.id} r={r} type={typeById.get(r.type_id)} name={names[r.user_id] ?? "Someone"} today={today} canCancel={isManager} changeTypes={isManager ? types : undefined} />
            ))}
          </ul>
        </section>
      )}

      {applying && (
        <ApplyDialog me={me} people={isManager ? people : null} types={activeTypes} holidays={holidays} balances={balances} onClose={() => setApplying(false)} canApprove={isManager} isAdmin={isAdmin} />
      )}
    </div>
  );
}

/** Employee page: managers add leave for this person (approved straight away by default). */
export function AddLeaveButton({
  me,
  person,
  types,
  holidays,
  balance,
  isAdmin,
}: {
  me: Person;
  person: Person;
  types: TaLeaveType[];
  holidays: { day: string; name: string }[];
  balance: LeaveBalance | null;
  isAdmin: boolean;
}) {
  const [open, setOpen] = useState(false);
  const activeTypes = types.filter((t) => t.active);
  return (
    <>
      <Button onClick={() => setOpen(true)} disabled={!activeTypes.length}>
        <Plus aria-hidden /> Add leave
      </Button>
      {open && (
        <ApplyDialog
          me={me}
          people={[person]}
          presetWho={person.id}
          types={activeTypes}
          holidays={holidays}
          balances={{ [person.id]: balance }}
          onClose={() => setOpen(false)}
          canApprove
          isAdmin={isAdmin}
        />
      )}
    </>
  );
}

/** Employee page: this person's leave, with Change and Cancel for managers. */
export function PersonLeaveList({ requests, types, today, canChange }: { requests: LeaveRequest[]; types: TaLeaveType[]; today: string; canChange: boolean }) {
  const typeById = new Map(types.map((t) => [t.id, t]));
  if (!requests.length) return <p className="rounded-xl border border-dashed p-4 text-center text-sm text-muted-foreground">No leave this year or last.</p>;
  return (
    <ul className="grid gap-3">
      {requests.map((r) => (
        <RequestCard key={r.id} r={r} type={typeById.get(r.type_id)} today={today} canCancel={canChange} changeTypes={canChange ? types : undefined} />
      ))}
    </ul>
  );
}
